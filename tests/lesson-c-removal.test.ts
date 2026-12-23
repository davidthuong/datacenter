import { describe, expect, it } from 'vitest';
import {
  apply,
  connectedTo,
  createState,
  devicePowerState,
  isAction,
  mountOf,
  occupantAtU,
  ping,
} from '../src/lessons/c/engine';
import type { Action, MovableDeviceId, State } from '../src/lessons/c/types';

const POSTS = ['front-left', 'front-right', 'rear-left', 'rear-right'] as const;
const movable: MovableDeviceId[] = ['srv-app02', 'srv-fs01', 'srv-db01', 'ups-01'];

function doAction(state: State, action: Action): State {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state;
}

function failAction(state: State, action: Action): string {
  const result = apply(state, action);
  expect(result.ok).toBe(false);
  return result.output ?? '';
}

function nutsAt(u: number): Action[] {
  return [
    ...POSTS.flatMap((post): Action[] => ([1, 3] as const).map((hole) => ({ type: 'place_nut', post, u, hole }))),
    { type: 'place_nut', post: 'front-left', u: u + 1, hole: 2 },
    { type: 'place_nut', post: 'front-right', u: u + 1, hole: 2 },
  ];
}

function deviceActions(deviceId: MovableDeviceId, u: number): Action[] {
  return [
    ...nutsAt(u),
    { type: 'attach_rail', side: 'left', u, deviceId },
    { type: 'attach_rail', side: 'right', u, deviceId },
    { type: 'lift_server', deviceId },
    { type: 'seat_server', deviceId },
    { type: 'slide_server', to: 'in', deviceId },
    { type: 'fasten_ear', side: 'left', deviceId },
    { type: 'fasten_ear', side: 'right', deviceId },
  ];
}

function removeMountedDevice(state: State, deviceId: Exclude<MovableDeviceId, 'srv-app02'>, removeNuts = true, removeRails = true): State {
  state = doAction(state, { type: 'power_off', deviceId });
  for (const cableId of Object.keys(state.cables).filter((id) => id.startsWith(deviceId === 'srv-fs01' ? 'fs01-' : 'db01-'))) {
    state = doAction(state, { type: 'disconnect_cable', cableId });
  }
  state = doAction(state, { type: 'unfasten_ear', side: 'left', deviceId });
  state = doAction(state, { type: 'unfasten_ear', side: 'right', deviceId });
  state = doAction(state, { type: 'slide_server', to: 'out', deviceId });
  state = doAction(state, { type: 'unseat_server', deviceId });
  state = doAction(state, { type: 'return_server', deviceId });
  if (removeRails) {
    state = doAction(state, { type: 'detach_rail', side: 'left', deviceId });
    state = doAction(state, { type: 'detach_rail', side: 'right', deviceId });
  }
  if (removeNuts) {
    const startU = deviceId === 'srv-fs01' ? 10 : 5;
    for (const action of nutsAt(startU)) {
      const nut = action as Extract<Action, { type: 'place_nut' }>;
      state = doAction(state, { type: 'remove_nut', post: nut.post, u: nut.u, hole: nut.hole });
    }
  }
  return state;
}

function removeUps(state: State, removeNuts = true): State {
  state = doAction(state, { type: 'unfasten_ear', side: 'left', deviceId: 'ups-01' });
  state = doAction(state, { type: 'unfasten_ear', side: 'right', deviceId: 'ups-01' });
  state = doAction(state, { type: 'slide_server', to: 'out', deviceId: 'ups-01' });
  state = doAction(state, { type: 'unseat_server', deviceId: 'ups-01' });
  state = doAction(state, { type: 'return_server', deviceId: 'ups-01' });
  state = doAction(state, { type: 'detach_rail', side: 'left', deviceId: 'ups-01' });
  state = doAction(state, { type: 'detach_rail', side: 'right', deviceId: 'ups-01' });
  if (removeNuts) {
    for (const action of nutsAt(1)) {
      const nut = action as Extract<Action, { type: 'place_nut' }>;
      state = doAction(state, { type: 'remove_nut', post: nut.post, u: nut.u, hole: nut.hole });
    }
  }
  return state;
}

describe('Lesson C removal and multi-device engine', () => {
  it('initializes FS01, DB01, and UPS with complete mechanical mounts and cage nuts', () => {
    const state = createState();
    for (const [deviceId, u] of [['srv-fs01', 10], ['srv-db01', 5], ['ups-01', 1]] as const) {
      expect(mountOf(state, deviceId)).toEqual({
        position: 'rails-in',
        rails: { left: u, right: u },
        ears: { left: true, right: true },
      });
      expect(state.devices[deviceId].startU).toBe(u);
      expect([1, 3].every((hole) => state.nuts[`front-left:${u}:${hole}`])).toBe(true);
      expect([1, 3].every((hole) => state.nuts[`front-right:${u}:${hole}`])).toBe(true);
      expect([1, 3].every((hole) => state.nuts[`rear-left:${u}:${hole}`])).toBe(true);
      expect([1, 3].every((hole) => state.nuts[`rear-right:${u}:${hole}`])).toBe(true);
      expect(state.nuts[`front-left:${u + 1}:2`]).toBe(true);
      expect(state.nuts[`front-right:${u + 1}:2`]).toBe(true);
    }
    // Plus one nut per rear post for each of the two switches.
    expect(Object.keys(state.nuts)).toHaveLength(34);
  });

  it('removes and reinstalls FS01 at another U, then reaches its static data IP', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    state = removeMountedDevice(state, 'srv-fs01');
    expect(mountOf(state, 'srv-fs01').position).toBe('cart');
    expect(occupantAtU(state, 10)).toBeUndefined();
    expect(state.mounts['srv-fs01'].off).toBe(true);

    for (const action of deviceActions('srv-fs01', 12)) state = doAction(state, action);
    state = doAction(state, { type: 'connect_cable', first: 'fs01-psu1', second: 'pdu-a-outlet-7' });
    state = doAction(state, { type: 'connect_cable', first: 'fs01-nic1', second: 'sw-core-port-24' });
    expect(devicePowerState(state, 'srv-fs01')).toBe(false);
    state = doAction(state, { type: 'press_power', deviceId: 'srv-fs01' });
    expect(devicePowerState(state, 'srv-fs01')).toBe(true);
    expect(ping(state, '10.20.30.11').success).toBe(true);
    expect(state.incidents.some((incident) => incident.code === 'production-powered-off')).toBe(true);
  });

  it('does not let APP02 overlap FS01 rails even after FS01 is off the rack', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    state = removeMountedDevice(state, 'srv-fs01', false, false);
    expect(mountOf(state, 'srv-fs01').position).toBe('cart');
    expect(mountOf(state, 'srv-fs01').rails).toEqual({ left: 10, right: 10 });
    expect(failAction(state, { type: 'attach_rail', side: 'left', u: 10 })).toContain('SRV-FS01');
    state = doAction(state, { type: 'detach_rail', side: 'left', deviceId: 'srv-fs01' });
    state = doAction(state, { type: 'detach_rail', side: 'right', deviceId: 'srv-fs01' });
    state = doAction(state, { type: 'attach_rail', side: 'left', u: 10 });
    state = doAction(state, { type: 'attach_rail', side: 'right', u: 10 });
    expect(mountOf(state, 'srv-app02').rails).toEqual({ left: 10, right: 10 });
  });

  it('removes DB01 while FS01 is off the rack and refuses a second held device', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    state = removeMountedDevice(state, 'srv-fs01', false, false);
    state = doAction(state, { type: 'power_off', deviceId: 'srv-db01' });
    for (const cableId of Object.keys(state.cables).filter((id) => id.startsWith('db01-'))) {
      state = doAction(state, { type: 'disconnect_cable', cableId });
    }
    state = doAction(state, { type: 'unfasten_ear', side: 'left', deviceId: 'srv-db01' });
    state = doAction(state, { type: 'unfasten_ear', side: 'right', deviceId: 'srv-db01' });
    state = doAction(state, { type: 'slide_server', to: 'out', deviceId: 'srv-db01' });
    state = doAction(state, { type: 'unseat_server', deviceId: 'srv-db01' });
    expect(mountOf(state, 'srv-db01').position).toBe('held');
    const message = failAction(state, { type: 'lift_server', deviceId: 'ups-01' });
    expect(message).toContain('SRV-DB01');
  });

  it('refuses lifting another device while one device is held', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    state = doAction(state, { type: 'lift_server' });
    const message = failAction(state, { type: 'lift_server', deviceId: 'srv-db01' });
    expect(message).toContain('SRV-APP02');
    expect(mountOf(state, 'srv-db01').position).toBe('rails-in');
  });

  it('removes all four devices and rebuilds all four at their original positions', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    state = removeMountedDevice(state, 'srv-fs01');
    state = removeMountedDevice(state, 'srv-db01');
    state = removeUps(state);
    // Only the switch nuts stay: the switches are not touched here.
    expect(Object.keys(state.nuts).sort()).toEqual(['rear-left:22:2', 'rear-left:23:2', 'rear-right:22:2', 'rear-right:23:2']);
    for (const deviceId of movable) {
      expect(mountOf(state, deviceId).position).toBe('cart');
      expect(mountOf(state, deviceId).rails).toEqual({});
    }
    for (const u of [1, 5, 10]) {
      expect(occupantAtU(state, u)).toBeUndefined();
      expect(occupantAtU(state, u + 1)).toBeUndefined();
    }

    for (const action of deviceActions('srv-app02', 14)) state = doAction(state, action);
    for (const action of deviceActions('srv-fs01', 10)) state = doAction(state, action);
    for (const action of deviceActions('srv-db01', 5)) state = doAction(state, action);
    for (const action of deviceActions('ups-01', 1)) state = doAction(state, action);
    expect(mountOf(state, 'srv-app02').position).toBe('rails-in');
    expect(mountOf(state, 'srv-fs01').position).toBe('rails-in');
    expect(mountOf(state, 'srv-db01').position).toBe('rails-in');
    expect(mountOf(state, 'ups-01').position).toBe('rails-in');
  });

  it('records UPS removal without changing PDU-powered production devices', () => {
    const before = createState();
    const beforeFsPsu = connectedTo(before, 'fs01-psu1');
    const beforeDbPsu = connectedTo(before, 'db01-psu1');
    let state = doAction(before, { type: 'call_helper' });
    state = removeUps(state, false);
    expect(state.incidents.some((incident) => incident.code === 'production-ups-removed' && incident.targetId === 'ups-01')).toBe(true);
    expect(connectedTo(state, 'fs01-psu1')).toBe(beforeFsPsu);
    expect(connectedTo(state, 'db01-psu1')).toBe(beforeDbPsu);
    expect(devicePowerState(state, 'srv-fs01')).toBe(true);
    expect(devicePowerState(state, 'srv-db01')).toBe(true);
  });

  it('keeps old no-deviceId APP02 actions compatible and validates optional deviceId exactly', () => {
    let state = createState();
    for (const action of deviceActions('srv-app02', 14)) {
      const legacy = { ...action } as Action;
      delete (legacy as Action & { deviceId?: MovableDeviceId }).deviceId;
      state = doAction(state, legacy);
    }
    expect(mountOf(state, 'srv-app02')).toMatchObject({ position: 'rails-in', rails: { left: 14, right: 14 }, ears: { left: true, right: true } });

    expect(isAction({ type: 'lift_server', deviceId: 'srv-fs01' })).toBe(true);
    expect(isAction({ type: 'lift_server', deviceId: 'unknown' })).toBe(false);
    expect(isAction({ type: 'lift_server', deviceId: 'srv-fs01', extra: true })).toBe(false);
    expect(isAction({ type: 'place_nut', post: 'front-left', u: 14, hole: 1, deviceId: 'srv-fs01' })).toBe(false);
  });

  it('leaves a spare hole-2 nut removable beside an attached rail', () => {
    let state = createState();
    state = doAction(state, { type: 'place_nut', post: 'front-left', u: 14, hole: 2 });
    for (const action of nutsAt(14).slice(0, 8)) state = doAction(state, action);
    state = doAction(state, { type: 'attach_rail', side: 'left', u: 14 });
    state = doAction(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 2 });
    expect(state.nuts['front-left:14:2']).toBeUndefined();
    expect(failAction(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 1 })).toContain('tháo ray trước');
  });

  it('rejects power actions for the UPS and names the required physical step', () => {
    const state = createState();
    expect(failAction(state, { type: 'press_power', deviceId: 'ups-01' })).toContain('UPS');
    expect(failAction(state, { type: 'power_off', deviceId: 'ups-01' })).toContain('UPS');
  });
});
