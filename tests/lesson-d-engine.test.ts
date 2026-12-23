import { describe, expect, it } from 'vitest';
import {
  apply,
  createState,
  evaluate,
  hints,
  isAction,
  isClosed,
  occupantAtU,
  ping,
  replayProgress,
  runCommand,
} from '../src/lessons/d/engine';
import { newServerIds, newServers, targetPlacements } from '../src/lessons/d/scenario';
import type { Action, State } from '../src/lessons/d/engine';
import type { NewServerId } from '../src/lessons/d/scenario';

const doAction = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state as State;
};

const fail = (state: State, action: Action): string => {
  const result = apply(state, action);
  expect(result.ok).toBe(false);
  return result.output ?? '';
};

function mechanicalActions(id: NewServerId): Action[] {
  const start = targetPlacements[id];
  const height = newServers[id].heightU;
  return [
    ...(['front-left', 'rear-left', 'front-right', 'rear-right'] as const).flatMap((post) => ([1, 3] as const).map((hole) => ({ type: 'place_nut', post, u: start, hole } as Action))),
    { type: 'place_nut', post: 'front-left', u: start + height - 1, hole: 2 },
    { type: 'place_nut', post: 'front-right', u: start + height - 1, hole: 2 },
    { type: 'attach_rail', side: 'left', u: start, deviceId: id },
    { type: 'attach_rail', side: 'right', u: start, deviceId: id },
    { type: 'lift_server', deviceId: id },
    { type: 'seat_server', deviceId: id },
    { type: 'slide_server', to: 'in', deviceId: id },
    { type: 'fasten_ear', side: 'left', deviceId: id },
    { type: 'fasten_ear', side: 'right', deviceId: id },
  ];
}

function cableActions(id: NewServerId): Action[] {
  const server = newServers[id];
  return [
    { type: 'connect_cable', first: `${id}-psu1`, second: `pdu-a-outlet-${server.outlets.a}` },
    { type: 'connect_cable', first: `${id}-psu2`, second: `pdu-b-outlet-${server.outlets.b}` },
    { type: 'connect_cable', first: `${id}-bmc`, second: `sw-mgmt-port-${server.ports.mgmt}` },
    { type: 'connect_cable', first: `${id}-nic1`, second: `sw-core-port-${server.ports.core}` },
  ];
}

function labelActions(id: NewServerId): Action[] {
  const server = newServers[id];
  const name = server.name.split(' · ')[0];
  return [
    { type: 'select_cable_label', cableId: `${id}-psu1`, label: `${name}:PSU1 > PDU A:${server.outlets.a}` },
    { type: 'select_cable_label', cableId: `${id}-psu2`, label: `${name}:PSU2 > PDU B:${server.outlets.b}` },
    { type: 'select_cable_label', cableId: `${id}-bmc`, label: `${name}:BMC > SW-MGMT:${server.ports.mgmt}` },
    { type: 'select_cable_label', cableId: `${id}-nic1`, label: `${name}:NIC1 > SW-CORE:${server.ports.core}` },
    { type: 'select_server_label', deviceId: id, label: name },
  ];
}

function correctOpenState(): State {
  let state = createState();
  state = doAction(state, { type: 'call_helper' });
  for (const id of newServerIds) {
    for (const action of mechanicalActions(id)) state = doAction(state, action);
    for (const action of cableActions(id)) state = doAction(state, action);
    state = doAction(state, { type: 'press_power', deviceId: id });
    for (const action of labelActions(id)) state = doAction(state, action);
  }
  return state;
}

function correctClosedState(): State {
  return doAction(correctOpenState(), { type: 'close_ticket', notes: 'Đã lắp đủ bốn server, kiểm tra ping và dán nhãn.' });
}

describe('Lesson D state and physical mechanics', () => {
  it('starts from a replayed, finished Lesson C state and adds four servers in the same State shape', () => {
    const state = createState();
    expect(state.devices['srv-app02'].startU).toBe(14);
    expect(state.serverPosition).toBe('rails-in');
    expect(state.poweredOn).toBe(true);
    expect(state.cables['srv-app02-nic1'].connectedTo).toBe('sw-core-port-24');
    expect(state.ticket).toEqual({ status: 'open', notes: '' });
    for (const id of newServerIds) {
      expect(state.mounts[id]).toEqual({ position: 'cart', rails: {}, ears: { left: false, right: false } });
      expect(state.devices[id].startU).toBe(0);
      expect(state.devices[id].heightU).toBe(newServers[id].heightU);
    }
  });

  it('validates new device actions without widening malformed shapes', () => {
    expect(isAction({ type: 'lift_server', deviceId: 'srv-web01' })).toBe(true);
    expect(isAction({ type: 'attach_rail', side: 'left', u: 12, deviceId: 'srv-web01' })).toBe(true);
    expect(isAction({ type: 'select_server_label', deviceId: 'srv-app03', label: 'SRV-APP03' })).toBe(true);
    expect(isAction({ type: 'lift_server', deviceId: 'unknown' })).toBe(false);
    expect(isAction({ type: 'attach_rail', side: 'left', u: 12, deviceId: 'srv-web01', extra: true })).toBe(false);
    expect(isAction({ type: 'select_server_label', deviceId: 'srv-web01' })).toBe(false);
  });

  it('records an incident only for heavy servers lifted alone', () => {
    let state = createState();
    state = doAction(state, { type: 'lift_server', deviceId: 'srv-web01' });
    expect(state.incidents).toHaveLength(0);
    state = createState();
    state = doAction(state, { type: 'lift_server', deviceId: 'srv-app03' });
    expect(state.incidents).toContainEqual(expect.objectContaining({ code: 'lifted-alone', targetId: 'srv-app03' }));
    state = createState();
    state = doAction(state, { type: 'lift_server', deviceId: 'srv-bak01' });
    expect(state.incidents).toContainEqual(expect.objectContaining({ code: 'lifted-alone', targetId: 'srv-bak01' }));
  });

  it('requires ear nuts at the top U for 1U, 2U, and 4U servers', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    const id: NewServerId = 'srv-bak01';
    const actions = mechanicalActions(id);
    for (const action of [...actions.slice(0, 8), ...actions.slice(10, 15)]) state = doAction(state, action);
    expect(fail(state, { type: 'fasten_ear', side: 'left', deviceId: id })).toContain('U19');
  });

  it('refuses rails that overlap existing servers, switches, or another new server', () => {
    let state = createState();
    for (const post of ['front-left', 'rear-left'] as const) for (const hole of [1, 3] as const) state.nuts[`${post}:22:${hole}`] = true;
    expect(fail(state, { type: 'attach_rail', side: 'left', u: 22, deviceId: 'srv-web01' })).toContain('chồng lên');

    state = createState();
    for (const post of ['front-left', 'rear-left'] as const) for (const hole of [1, 3] as const) state.nuts[`${post}:10:${hole}`] = true;
    expect(fail(state, { type: 'attach_rail', side: 'left', u: 10, deviceId: 'srv-bak01' })).toContain('chồng lên');

    state = createState();
    for (const post of ['front-left', 'rear-left'] as const) for (const hole of [1, 3] as const) state = doAction(state, { type: 'place_nut', post, u: 30, hole });
    state = doAction(state, { type: 'attach_rail', side: 'left', u: 30, deviceId: 'srv-web01' });
    for (const post of ['front-right', 'rear-right'] as const) for (const hole of [1, 3] as const) state = doAction(state, { type: 'place_nut', post, u: 30, hole });
    expect(fail(state, { type: 'attach_rail', side: 'right', u: 30, deviceId: 'srv-app03' })).toContain('ray của SRV-WEB01');
  });

  it('mounts each server with the correct height and occupancy', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    for (const id of newServerIds) {
      for (const action of mechanicalActions(id)) state = doAction(state, action);
      const start = targetPlacements[id];
      for (let u = start; u < start + newServers[id].heightU; u += 1) expect(occupantAtU(state, u)).toBe(id);
    }
  });
});

describe('Lesson D cabling, power, and ping', () => {
  it('allows a full correct run and pings all eight factory addresses', () => {
    const state = correctOpenState();
    for (const id of newServerIds) {
      expect(ping(state, newServers[id].bmcIp).success).toBe(true);
      expect(ping(state, newServers[id].dataIp).success).toBe(true);
    }
    const closed = doAction(state, { type: 'close_ticket', notes: 'Đã hoàn tất CHG-2026-0142.' });
    expect(isClosed(closed)).toBe(true);
    expect(evaluate(closed).criteria).toHaveLength(7);
    expect(evaluate(closed).passed).toBe(true);
  });

  it('keeps BMC dependent on standby power but data dependent on the running server', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    for (const action of mechanicalActions('srv-web01')) state = doAction(state, action);
    state = doAction(state, { type: 'connect_cable', first: 'srv-web01-psu1', second: 'pdu-a-outlet-11' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-web01-bmc', second: 'sw-mgmt-port-17' });
    expect(ping(state, '10.20.99.61').success).toBe(true);
    expect(ping(state, '10.20.30.61').success).toBe(false);
    state = doAction(state, { type: 'press_power', deviceId: 'srv-web01' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-web01-nic1', second: 'sw-core-port-14' });
    expect(ping(state, '10.20.30.61').success).toBe(true);
  });

  it('accepts wrong ports physically but leaves VLAN-mismatched and shutdown links down', () => {
    let state = createState();
    state = doAction(state, { type: 'call_helper' });
    for (const action of mechanicalActions('srv-web02')) state = doAction(state, action);
    state = doAction(state, { type: 'connect_cable', first: 'srv-web02-psu1', second: 'pdu-a-outlet-12' });
    state = doAction(state, { type: 'press_power', deviceId: 'srv-web02' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-web02-bmc', second: 'sw-mgmt-port-19' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-web02-nic1', second: 'sw-core-port-16' });
    expect(ping(state, '10.20.99.62').success).toBe(false);
    expect(ping(state, '10.20.30.62').success).toBe(false);
    expect(state.cables['srv-web02-bmc'].connectedTo).toBe('sw-mgmt-port-19');
    expect(state.cables['srv-web02-nic1'].connectedTo).toBe('sw-core-port-16');
  });

  it('supports help, clear, and ping commands for the D state', () => {
    const state = correctOpenState();
    expect(runCommand(state, 'help').output).toContain('ping <ip>');
    expect(runCommand(state, 'clear').output).toBe('');
    expect(runCommand(state, 'ping 10.20.99.51').output).toContain('64 bytes');
    expect(runCommand(state, 'ping 10.20.30.43').output).toContain('64 bytes');
  });

  it('replays a saved D action log to the same state', () => {
    const actions: Action[] = [
      { type: 'call_helper' },
      ...mechanicalActions('srv-web01'),
      ...cableActions('srv-web01'),
      { type: 'press_power', deviceId: 'srv-web01' },
    ];
    const live = actions.reduce(doAction, createState());
    const replay = replayProgress({ version: 1, actions });
    expect(replay.valid).toBe(true);
    expect(replay.state).toEqual(live);
  });
});

describe('Lesson D evaluation, criteria, and hints', () => {
  it('can fail each of the seven criteria independently', () => {
    const correct = correctOpenState();
    const closed = correctClosedState();
    expect(evaluate(closed).criteria.every((criterion) => criterion.passed)).toBe(true);

    const installation = structuredClone(closed);
    installation.mounts['srv-web01'].ears.left = false;
    expect(evaluate(installation).criteria.find((criterion) => criterion.id === 'installation')?.passed).toBe(false);

    const power = structuredClone(closed);
    power.cables['srv-bak01-psu1'].connectedTo = 'pdu-b-outlet-9';
    expect(evaluate(power).criteria.find((criterion) => criterion.id === 'power')?.passed).toBe(false);

    const network = structuredClone(closed);
    network.cables['srv-app03-nic1'].connectedTo = 'sw-core-port-16';
    expect(evaluate(network).criteria.find((criterion) => criterion.id === 'network')?.passed).toBe(false);

    const connectivity = structuredClone(correct);
    connectivity.devices['srv-web01'].powered = false;
    const connectivityClosed = doAction(connectivity, { type: 'close_ticket', notes: 'Ghi chú.' });
    expect(evaluate(connectivityClosed).criteria.find((criterion) => criterion.id === 'ping')?.passed).toBe(false);

    const documentation = structuredClone(closed);
    documentation.labels['srv-web01'] = 'SAI';
    expect(evaluate(documentation).criteria.find((criterion) => criterion.id === 'documentation')?.passed).toBe(false);

    const safety = structuredClone(closed);
    safety.incidents.push({ code: 'test-incident', message: 'Sự cố thử nghiệm.' });
    expect(evaluate(safety).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);

    expect(evaluate(correct).criteria.find((criterion) => criterion.id === 'ticket')?.passed).toBe(false);
  });

  it('keeps hints at three levels and makes the first level non-prescriptive', () => {
    expect(hints(createState())).toHaveLength(3);
    expect(hints(createState())[0]).not.toMatch(/PDU A:9|PDU B:9|SW-MGMT:15|SW-CORE:12/);
    expect(hints(correctOpenState())).toHaveLength(3);
  });
});

describe('Lesson C rules cannot bypass the new servers', () => {
  const id: NewServerId = 'srv-app03';
  const u = targetPlacements[id];
  const run = (actions: Action[]): State => actions.reduce(doAction, createState());

  it('keeps cage nuts that hold a new rail or a new ear screw', () => {
    const state = run(mechanicalActions(id));
    expect(fail(state, { type: 'remove_nut', post: 'front-left', u, hole: 1 })).toContain('SRV-APP03');
    expect(fail(state, { type: 'remove_nut', post: 'front-left', u: u + 1, hole: 2 })).toContain('SRV-APP03');
  });

  it('keeps an older machine or a switch off rails that have no server yet', () => {
    const rails = mechanicalActions(id).slice(0, 12);
    let state = run(rails);
    state = doAction(state, { type: 'unfasten_ear', side: 'left' });
    state = doAction(state, { type: 'unfasten_ear', side: 'right' });
    for (const cable of ['srv-app02-psu1', 'srv-app02-psu2', 'srv-app02-bmc', 'srv-app02-nic1']) {
      state = apply(state, { type: 'disconnect_cable', cableId: cable }).state as State;
    }
    state = doAction(state, { type: 'slide_server', to: 'out' });
    state = doAction(state, { type: 'unseat_server' });
    state = doAction(state, { type: 'detach_rail', side: 'left' });
    expect(fail(state, { type: 'attach_rail', side: 'left', u })).toContain('SRV-APP03');
  });

  it('allows only one device in hand across old and new machines', () => {
    const state = run([{ type: 'call_helper' }, { type: 'lift_server', deviceId: id }]);
    expect(fail(state, { type: 'lift_server', deviceId: 'srv-fs01' })).toContain('SRV-APP03');
    expect(fail(state, { type: 'lift_fixture', deviceId: 'pdu-a' })).toContain('SRV-APP03');
  });

  it('hints about the machine the learner already started', () => {
    const state = run([{ type: 'lift_server', deviceId: 'srv-web02' }]);
    expect(hints(state).join(' ')).toContain('SRV-WEB02');
  });
});
