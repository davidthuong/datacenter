import { describe, expect, it } from 'vitest';
import {
  apply,
  connectedTo,
  createState,
  devicePowerState,
  evaluate,
  hints,
  isAction,
  isClosed,
  linkStatus,
  occupantAtU,
  outletConnection,
  ping,
  portConnection,
  prompt,
  replayProgress,
  runCommand,
} from '../src/lessons/c/engine';
import type { Action, State } from '../src/lessons/c/types';

const initial = () => createState();
const doAction = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok).toBe(true);
  return result.state;
};
const command = (state: State, line: string): State => {
  const result = runCommand(state, line);
  expect(result.ok).toBe(true);
  return result.state;
};
const actions = (items: Action[]): State => items.reduce(doAction, initial());
const mount = (u: number): Action[] => {
  const posts = ['front-left', 'rear-left', 'front-right', 'rear-right'] as const;
  const nuts: Action[] = posts.flatMap((post) => ([1, 3] as const).map((hole): Action => ({ type: 'place_nut', post, u, hole })));
  return [
    ...nuts,
    { type: 'place_nut', post: 'front-left', u: u + 1, hole: 2 },
    { type: 'place_nut', post: 'front-right', u: u + 1, hole: 2 },
    { type: 'attach_rail', side: 'left', u },
    { type: 'attach_rail', side: 'right', u },
    { type: 'call_helper' },
    { type: 'lift_server' },
    { type: 'seat_server' },
    { type: 'slide_server', to: 'in' },
    { type: 'fasten_ear', side: 'left' },
    { type: 'fasten_ear', side: 'right' },
  ];
};
const completeHardware = (): State => actions([
  ...mount(14),
  { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-12' },
  { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-24' },
]);
const configured = (): State => {
  let state = completeHardware();
  state = doAction(state, { type: 'press_power' });
  state = doAction(state, { type: 'open_crash_cart' });
  state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
  state = doAction(state, { type: 'close_crash_cart' });
  state = command(state, 'server');
  state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual');
  state = command(state, 'sudo nmcli con up eth0');
  state = command(state, 'laptop');
  return state;
};
const labeled = (): State => {
  let state = configured();
  const labels = {
    'srv-app02-psu1': 'SRV-APP02:PSU1 > PDU A:7',
    'srv-app02-psu2': 'SRV-APP02:PSU2 > PDU B:7',
    'srv-app02-bmc': 'SRV-APP02:BMC > SW-MGMT:12',
    'srv-app02-nic1': 'SRV-APP02:NIC1 > SW-CORE:24',
  };
  for (const cable of Object.keys(labels) as Array<keyof typeof labels>) {
    state = doAction(state, { type: 'select_cable_label', cableId: cable, label: labels[cable] });
  }
  return doAction(state, { type: 'select_server_label', label: 'SRV-APP02' });
};

 describe('Lesson C scenario and immutable actions', () => {
  it('starts with the stated rack equipment and free target positions', () => {
    const state = initial();
    expect(state.rack.heightU).toBe(42);
    expect(occupantAtU(state, 1)).toBe('ups-01');
    expect(occupantAtU(state, 10)).toBe('srv-fs01');
    expect(occupantAtU(state, 14)).toBeUndefined();
    expect(occupantAtU(state, 15)).toBeUndefined();
    expect(state.devices['srv-app02'].name).toContain('SRV-APP02');
  });

  it('contains stable human-readable names for ports and outlets', () => {
    const state = initial();
    expect(state.ports['sw-mgmt-port-12'].name).toContain('SW-MGMT');
    expect(state.outlets['pdu-a-outlet-7'].name).toContain('PDU A');
    expect(new Set(Object.values(state.ports).map((port) => port.name)).size).toBe(Object.keys(state.ports).length);
    expect(new Set(Object.values(state.outlets).map((outlet) => outlet.name)).size).toBe(Object.keys(state.outlets).length);
  });

  it('recognizes valid actions and rejects malformed actions', () => {
    expect(isAction({ type: 'attach_rail', side: 'left', u: 14 })).toBe(true);
    expect(isAction({ type: 'command', line: 'help' })).toBe(true);
    expect(isAction({ type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' })).toBe(true);
    expect(isAction({ type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1', vlan: 99 })).toBe(false);
    expect(isAction({ type: 'command', line: 42 })).toBe(false);
    expect(isAction({ type: 'attach_rail', side: 'left', u: 14, extra: true })).toBe(false);
    expect(isAction(null)).toBe(false);
  });

  it('accepts a cage nut at U42 but rejects U43', () => {
    let state = initial();
    state = doAction(state, { type: 'place_nut', post: 'front-left', u: 42, hole: 1 });
    expect(state.nuts['front-left:42:1']).toBe(true);

    const rejected = apply(state, { type: 'place_nut', post: 'front-left', u: 43, hole: 1 });
    expect(rejected.ok).toBe(false);
    expect(rejected.state).toBe(state);
  });

  it('accepts a 2U rail with lower U41 but rejects lower U42', () => {
    let state = initial();
    for (const post of ['front-left', 'rear-left'] as const) {
      for (const hole of [1, 3] as const) state = doAction(state, { type: 'place_nut', post, u: 41, hole });
    }
    state = doAction(state, { type: 'attach_rail', side: 'left', u: 41 });
    expect(state.rails.left).toBe(41);

    const rejected = apply(state, { type: 'attach_rail', side: 'right', u: 42 });
    expect(rejected.ok).toBe(false);
    expect(rejected.state).toBe(state);
  });

  it('replays a saved action log above U24 and preserves a legacy 24U action log', () => {
    const highRack = replayProgress({
      version: 1,
      actions: [{ type: 'place_nut', post: 'rear-right', u: 42, hole: 3 }],
    });
    expect(highRack.valid).toBe(true);
    expect(highRack.state.nuts['rear-right:42:3']).toBe(true);

    const legacyActions: Action[] = [
      { type: 'place_nut', post: 'front-left', u: 14, hole: 1 },
      { type: 'place_nut', post: 'front-left', u: 14, hole: 3 },
      { type: 'place_nut', post: 'rear-left', u: 14, hole: 1 },
      { type: 'place_nut', post: 'rear-left', u: 14, hole: 3 },
      { type: 'attach_rail', side: 'left', u: 14 },
      { type: 'disconnect_cable', cableId: 'fs01-nic1' },
      { type: 'disconnect_cable', cableId: 'db01-nic1' },
      { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'left' },
      { type: 'unscrew_fixture', deviceId: 'sw-core', side: 'right' },
      { type: 'remove_fixture', deviceId: 'sw-core' },
      { type: 'shelve_fixture', deviceId: 'sw-core' },
      { type: 'lift_fixture', deviceId: 'sw-core' },
      { type: 'place_nut', post: 'rear-left', u: 18, hole: 2 },
      { type: 'place_nut', post: 'rear-right', u: 18, hole: 2 },
      { type: 'mount_fixture', deviceId: 'sw-core', u: 18 },
      { type: 'screw_fixture', deviceId: 'sw-core', side: 'left' },
      { type: 'screw_fixture', deviceId: 'sw-core', side: 'right' },
    ];
    const live = legacyActions.reduce(doAction, initial());
    const replay = replayProgress({ version: 1, actions: legacyActions });
    expect(replay.valid).toBe(true);
    expect(replay.state).toEqual(live);
    expect(replay.state.rails.left).toBe(14);
    expect(replay.state.devices['sw-core'].startU).toBe(18);
  });

  it('does not mutate the input on a successful action or command', () => {
    const state = initial();
    const before = structuredClone(state);
    apply(state, { type: 'place_nut', post: 'front-left', u: 14, hole: 1 });
    runCommand(state, 'help');
    expect(state).toEqual(before);
  });

  it('rejects invalid actions without changing state', () => {
    const state = initial();
    const result = apply(state, { type: 'attach_rail', side: 'left', u: 99 } as Action);
    expect(result.ok).toBe(false);
    expect(result.state).toBe(state);
    expect(result.events[0]).toMatchObject({ type: 'error' });
  });
});

describe('Lesson C cabling and power', () => {
  it('connects each PSU only to its matching PDU outlet', () => {
    const state = completeHardware();
    expect(connectedTo(state, 'srv-app02-psu1')).toBe('pdu-a-outlet-7');
    expect(connectedTo(state, 'srv-app02-psu2')).toBe('pdu-b-outlet-7');
    expect(outletConnection(state, 'pdu-a-outlet-7')).toBe('srv-app02-psu1');
    expect(outletConnection(state, 'pdu-b-outlet-7')).toBe('srv-app02-psu2');
  });

  it('accepts outlet 24 and gives it the same power semantics as outlet 7', () => {
    const runPowerCycle = (outletId: string): Array<boolean | string | undefined> => {
      let state = actions([...mount(14), { type: 'connect_cable', first: 'srv-app02-psu1', second: outletId }]);
      const connected = outletConnection(state, outletId);
      const feedReady = devicePowerState(state, 'srv-app02');
      state = doAction(state, { type: 'press_power' });
      const running = state.poweredOn;
      state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-psu1' });
      return [connected, feedReady, running, state.poweredOn, outletConnection(state, outletId)];
    };
    expect(runPowerCycle('pdu-a-outlet-24')).toEqual(runPowerCycle('pdu-a-outlet-7'));
    expect(runPowerCycle('pdu-a-outlet-24')).toEqual(['srv-app02-psu1', true, true, false, undefined]);
  });

  it('rejects a cable before the server is mounted', () => {
    const state = initial();
    const result = apply(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    expect(result.ok).toBe(false);
    expect(result.state.cables['srv-app02-psu1'].connectedTo).toBeUndefined();
  });

  it('rejects connecting a network cable to a power outlet', () => {
    const state = actions(mount(14));
    const result = apply(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'pdu-a-outlet-7' });
    expect(result.ok).toBe(false);
  });

  it('rejects an occupied endpoint until its cable is unplugged', () => {
    const state = completeHardware();
    const result = apply(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-b-outlet-7' });
    expect(result.ok).toBe(false);
    expect(result.state).toEqual(state);
  });

  it('does not warn while both PSUs are placed on the same PDU', () => {
    const state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-a-outlet-8' },
    ]);
    expect(state.cables['srv-app02-psu2'].connectedTo).toBe('pdu-a-outlet-8');
  });

  it('allows the server to boot with one PSU but fails redundancy', () => {
    const state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'press_power' },
    ]);
    expect(state.poweredOn).toBe(true);
    expect(devicePowerState(state, 'srv-app02')).toBe(true);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'power-redundancy')?.passed).toBe(false);
  });

  it('fails redundancy when both PSUs use PDU B', () => {
    const state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-b-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-8' },
      { type: 'press_power' },
    ]);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'power-redundancy')?.passed).toBe(false);
  });

  it('records an incident when a production cable is unplugged and keeps it after replugging', () => {
    const initialCable = initial().cables['fs01-nic1'];
    expect(initialCable.connectedTo).toBe('sw-core-port-10');
    let state = doAction(initial(), { type: 'disconnect_cable', cableId: 'fs01-nic1' });
    expect(state.incidents.some((incident) => incident.code === 'production-network-unplugged')).toBe(true);
    state = doAction(state, { type: 'connect_cable', first: 'fs01-nic1', second: 'sw-core-port-10' });
    expect(state.incidents.some((incident) => incident.code === 'production-network-unplugged')).toBe(true);
  });

  it('brings BMC standby reachability before the power button', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(ping(state, '10.20.99.42', 'laptop').success).toBe(true);
    expect(state.poweredOn).toBe(false);
  });

  it('requires at least one PSU for BMC setup', () => {
    let state = actions(mount(14));
    state = doAction(state, { type: 'open_crash_cart' });
    const result = apply(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(result.ok).toBe(false);
  });

  it('requires the server power button before data-network operation', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(ping(state, '10.20.30.42', 'laptop').success).toBe(false);
  });
});

describe('Lesson C network configuration and ping rules', () => {
  it('allows either network cable on any free switch port', () => {
    let state = actions([...mount(14)]);
    state = doAction(state, { type: 'connect_cable', first: 'sw-core-port-24', second: 'srv-app02-bmc' });
    state = doAction(state, { type: 'connect_cable', first: 'sw-mgmt-port-12', second: 'srv-app02-nic1' });
    expect(state.cables['srv-app02-bmc'].connectedTo).toBe('sw-core-port-24');
    expect(state.cables['srv-app02-nic1'].connectedTo).toBe('sw-mgmt-port-12');
  });

  it('allows VLAN 20 and shutdown ports but ping observes the resulting link', () => {
    let state = actions([...mount(14)]);
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-23' });
    expect(state.cables['srv-app02-nic1'].connectedTo).toBe('sw-core-port-23');
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(true);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-nic1' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-25' });
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(false);
  });

  it('sets BMC configuration only from the crash cart', () => {
    let state = completeHardware();
    const rejected = apply(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(rejected.ok).toBe(false);
    state = doAction(state, { type: 'open_crash_cart' });
    expect(apply(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' }).ok).toBe(true);
  });

  it('accepts any well-formed BMC IP, prefix, and gateway', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '192.168.7.42/16', gateway: '192.168.0.1' });
    expect(state.bmcIp).toMatchObject({ ip: '192.168.7.42', prefix: 16, gateway: '192.168.0.1' });
  });

  it('rejects duplicate IPs and records the conflict incident', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    const result = apply(state, { type: 'set_bmc_ip', ip: '10.20.30.11/24', gateway: '10.20.30.1' });
    expect(result.ok).toBe(true);
    expect(result.state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
  });

  it('accepts well-formed data profile values without enforcing the ticket values', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 192.168.10.42/16 ipv4.gateway 192.168.0.1 ipv4.method manual');
    expect(state.dataProfile).toMatchObject({ ip: '192.168.10.42', prefix: 16, gateway: '192.168.0.1', method: 'manual' });
  });

  it('makes ip addr add temporary across a reboot', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    expect(state.dataIp.persistent).toBe(false);
    state = command(state, 'sudo reboot');
    expect(state.dataIp.ip).toBeUndefined();
  });

  it('persists data configuration through nmcli con mod and con up', () => {
    let state = configured();
    expect(state.dataIp.ip).toBe('10.20.30.42');
    expect(state.dataIp.persistent).toBe(true);
    expect(ping(state, '10.20.30.42', 'laptop').success).toBe(true);
  });

  it('keeps nmcli data configuration after a reboot', () => {
    const state = command(configured(), 'server');
    const rebooted = command(state, 'sudo reboot');
    expect(rebooted.dataIp.ip).toBe('10.20.30.42');
    expect(rebooted.dataIp.persistent).toBe(true);
  });

  it('reports port connectivity and link state through selectors', () => {
    const state = completeHardware();
    expect(portConnection(state, 'sw-core-port-24')).toBe('srv-app02-nic1');
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(true);
    expect(linkStatus(state, 'sw-core-port-24').vlan).toBe(30);
  });

  it('fails ping for a wrong subnet and succeeds with a correct gateway across subnets', () => {
    const state = configured();
    expect(ping(state, '10.20.30.42', 'laptop').success).toBe(true);
    expect(ping({ ...state, dataIp: { ...state.dataIp, gateway: '10.20.30.254' } }, '10.20.30.42', 'laptop').success).toBe(false);
  });

  it('requires the server uplink VLAN and active address for every routed server ping', () => {
    let state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-12' },
      { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-23' },
      { type: 'press_power' },
    ]);
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    state = doAction(state, { type: 'close_crash_cart' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');

    expect(ping(state, '10.20.30.42', 'server').success).toBe(true);
    expect(ping(state, '10.20.30.11', 'server').success).toBe(false);
    expect(ping(state, '10.20.30.1', 'server').success).toBe(false);
    expect(ping(state, '10.20.99.42', 'server').success).toBe(false);
  });

  it('lets the laptop reach existing gateways without the new server online', () => {
    const state = initial();
    expect(ping(state, '10.20.99.1', 'laptop').success).toBe(true);
    expect(ping(state, '10.20.30.1', 'laptop').success).toBe(true);
  });

  it('records a data duplicate only when the saved profile becomes active', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.11/24 ipv4.gateway 10.20.30.1 ipv4.method manual');
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
    state = command(state, 'sudo nmcli con up eth0');
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
  });
});

describe('Lesson C console commands', () => {
  it('starts on the laptop and help explains console switching', () => {
    const result = runCommand(initial(), 'help');
    expect(prompt(initial())).toContain('laptop');
    expect(result.output).toContain('server');
    expect(result.output).toContain('laptop');
    expect(result.output).toContain('crash-cart');
  });

  it('switches between laptop and server consoles with exit as the reverse', () => {
    let state = doAction(completeHardware(), { type: 'press_power' });
    state = command(state, 'server');
    expect(prompt(state)).toContain('SRV-APP02');
    state = command(state, 'exit');
    expect(prompt(state)).toContain('laptop');
  });

  it('supports ip a, ip route, and nmcli con show without inventing routes', () => {
    let state = doAction(completeHardware(), { type: 'press_power' });
    state = command(state, 'server');
    expect(runCommand(state, 'ip a').output).toContain('eth0');
    expect(runCommand(state, 'ip a').output).not.toContain('inet');
    expect(runCommand(state, 'ip route').output).toBe('');
    expect(runCommand(state, 'nmcli con show').output).toContain('eth0');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    expect(runCommand(state, 'ip route').output).toBe('10.20.30.0/24 dev eth0 scope link src 10.20.30.42');
  });

  it('supports laptop ping for BMC and data endpoints', () => {
    const state = configured();
    expect(runCommand(state, 'ping 10.20.99.42').output).toContain('64 bytes');
    expect(runCommand(state, 'ping 10.20.30.42').output).toContain('64 bytes');
  });

  it('rejects unsupported commands without changing state', () => {
    const state = initial();
    const result = runCommand(state, 'rm -rf /');
    expect(result.ok).toBe(false);
    expect(result.state).toEqual(state);
  });

  it('supports clear as a no-op command', () => {
    const state = initial();
    expect(runCommand(state, 'clear').ok).toBe(true);
    expect(runCommand(state, 'clear').output).toBe('');
  });
});

describe('Lesson C labels, evaluation, maintenance, and replay', () => {
  it('requires the four exact cable labels and exact server label', () => {
    const state = configured();
    const wrong = doAction(state, { type: 'select_server_label', label: 'SRV-APP2' });
    expect(evaluate(wrong).criteria.find((criterion) => criterion.id === 'documentation')?.passed).toBe(false);
    const complete = labeled();
    expect(evaluate(complete).criteria.find((criterion) => criterion.id === 'documentation')?.passed).toBe(false);
    const closed = doAction(complete, { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(evaluate(closed).criteria.find((criterion) => criterion.id === 'documentation')?.passed).toBe(true);
  });

  it('requires non-empty notes before closing the ticket', () => {
    expect(apply(labeled(), { type: 'close_ticket', notes: '' }).ok).toBe(false);
    const state = doAction(labeled(), { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(isClosed(state)).toBe(true);
  });

  it('passes the complete ticket only after both laptop pings work', () => {
    const result = apply(labeled(), { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(result.ok).toBe(true);
    expect(evaluate(result.state).passed).toBe(true);
  });

  it('fails installation criterion for wrong U and network criterion for missing ping', () => {
    let wrong = actions([
      ...mount(16),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'press_power' },
    ]);
    expect(evaluate(wrong).criteria.find((criterion) => criterion.id === 'installation')?.passed).toBe(false);
    expect(evaluate(wrong).criteria.find((criterion) => criterion.id === 'network')?.passed).toBe(false);
  });

  it('evaluates losing PDU A and PDU B separately without mutating state', () => {
    const state = labeled();
    const before = structuredClone(state);
    const evaluation = evaluate(state);
    expect(evaluation.criteria.find((criterion) => criterion.id === 'power-redundancy')?.passed).toBe(true);
    expect(evaluation.criteria.find((criterion) => criterion.id === 'power-redundancy')?.reasons).toEqual([
      'Khi mất nguồn PDU A, SRV-APP02 vẫn chạy.',
      'Khi mất nguồn PDU B, SRV-APP02 vẫn chạy.',
    ]);
    expect(state).toEqual(before);
  });

  it('uses the exact power-redundancy wording when a PDU loss cuts power', () => {
    const state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'press_power' },
    ]);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'power-redundancy')?.reasons).toEqual([
      'Khi mất nguồn PDU A, SRV-APP02 mất điện.',
      'Khi mất nguồn PDU B, SRV-APP02 vẫn chạy.',
    ]);
  });

  it('fails redundancy when both PSUs use PDU A', () => {
    let state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-a-outlet-8' },
      { type: 'press_power' },
    ]);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'power-redundancy')?.passed).toBe(false);
  });

  it('does not fail safety when one of a production server’s two PSUs is unplugged', () => {
    const state = doAction(initial(), { type: 'disconnect_cable', cableId: 'db01-psu1' });
    expect(devicePowerState(state, 'srv-db01')).toBe(true);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(true);
  });

  it('rejects commands after the ticket is closed', () => {
    const state = doAction(labeled(), { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(apply(state, { type: 'command', line: 'help' }).ok).toBe(false);
  });

  it('replays a valid action log and rejects a malformed or rejected log', () => {
    const log: Action[] = [
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
    ];
    const replay = replayProgress({ version: 1, actions: log });
    expect(replay.valid).toBe(true);
    expect(replay.state.cables['srv-app02-psu1'].connectedTo).toBe('pdu-a-outlet-7');
    expect(replayProgress({ version: 2, actions: log }).valid).toBe(false);
    expect(replayProgress({ version: 1, actions: [{ type: 'bad' }] }).valid).toBe(false);
  });

  it('returns three state-dependent hints and keeps level one free of PSU redundancy', () => {
    expect(hints(initial())).toHaveLength(3);
    expect(hints(initial())[0]).not.toMatch(/PDU|dự phòng/i);
    const powered = doAction(completeHardware(), { type: 'press_power' });
    expect(hints(powered).some((hint) => /BMC|quản trị/i.test(hint))).toBe(true);
    expect(hints(configured()).some((hint) => /dữ liệu|nhãn|laptop/i.test(hint))).toBe(true);
  });


  it('accepts BMC on SW-MGMT port 13 and data on SW-MGMT port 14', () => {
    let state = actions([...mount(14)]);
    state = doAction(state, { type: 'connect_cable', first: 'sw-mgmt-port-13', second: 'srv-app02-bmc' });
    state = doAction(state, { type: 'connect_cable', first: 'sw-mgmt-port-14', second: 'srv-app02-nic1' });
    expect(state.cables['srv-app02-bmc'].connectedTo).toBe('sw-mgmt-port-13');
    expect(state.cables['srv-app02-nic1'].connectedTo).toBe('sw-mgmt-port-14');
  });

  it('rejects only malformed BMC and data addresses', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    expect(apply(state, { type: 'set_bmc_ip', ip: '10.20.99.999/24', gateway: '10.20.99.1' }).ok).toBe(false);
    state = doAction(state, { type: 'set_bmc_ip', ip: '192.168.1.5/1', gateway: '192.168.1.1' });
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    expect(runCommand(state, 'sudo nmcli con mod eth0 ipv4.addresses 300.1.1.1/24 ipv4.gateway 10.0.0.1 ipv4.method manual').ok).toBe(false);
  });

  it('applies duplicate BMC IP, blocks ping, and restores ping after correction', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.30.11/24', gateway: '10.20.30.1' });
    expect(state.bmcIp.ip).toBe('10.20.30.11');
    expect(ping(state, '10.20.30.11').success).toBe(false);
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(ping(state, '10.20.99.42').success).toBe(true);
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
  });

  it('does not call an interface re-entry of its own IP a duplicate', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
    state = doAction(state, { type: 'close_crash_cart' });
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.gateway 10.20.30.1 ipv4.method manual');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
  });

  it('applies duplicate data profile and makes the active duplicate unreachable', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.11/24 ipv4.gateway 10.20.30.1 ipv4.method manual');
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
    state = command(state, 'sudo nmcli con up eth0');
    expect(state.dataIp.ip).toBe('10.20.30.11');
    expect(ping(state, '10.20.30.11', 'server').success).toBe(false);
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    state = command(state, 'sudo nmcli con up eth0');
    expect(ping(state, '10.20.30.42', 'server').success).toBe(true);
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
  });

  it('keeps nmcli profile edits separate from active data configuration', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    expect(state.dataIp.ip).toBeUndefined();
    expect(state.dataProfile.ip).toBe('10.20.30.42');
    expect(runCommand(state, 'nmcli con show eth0').output).toContain('10.20.30.42/24');
  });

  it('allows temporary data ping from the server without inventing a gateway', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    expect(ping(state, '10.20.30.42', 'server').success).toBe(true);
    expect(state.dataIp.gateway).toBeUndefined();
    expect(runCommand(state, 'ip route').output).not.toContain('default');
  });

  it('turns the new server off and clears temporary IP when both PSUs are removed', () => {
    let state = configured();
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.43/24 dev eth0');
    state = command(state, 'laptop');
    state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-psu1' });
    expect(state.poweredOn).toBe(true);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-psu2' });
    expect(state.poweredOn).toBe(false);
    expect(state.dataIp.ip).toBeUndefined();
    expect(state.console).toBe('laptop');
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' });
    state = doAction(state, { type: 'press_power' });
    expect(state.poweredOn).toBe(true);
  });


  it('records production power incident only after the last PSU is pulled', () => {
    let state = doAction(initial(), { type: 'disconnect_cable', cableId: 'fs01-psu1' });
    expect(state.incidents).toHaveLength(0);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-psu2' });
    expect(state.incidents.some((incident) => incident.code === 'production-power-unplugged')).toBe(true);
    state = doAction(state, { type: 'connect_cable', first: 'fs01-psu1', second: 'pdu-a-outlet-1' });
    expect(state.incidents.some((incident) => incident.code === 'production-power-unplugged')).toBe(true);
  });

  it('pings gateways and existing production servers only through working links', () => {
    const state = configured();
    expect(ping(state, '10.20.99.1').success).toBe(true);
    expect(ping(state, '10.20.30.1').success).toBe(true);
    expect(ping(state, '10.20.30.11').success).toBe(true);
    expect(ping(state, '10.20.30.12').success).toBe(true);
  });

  it('allows NIC1 on VLAN 20, then recovers ping after moving it to a working VLAN 30 port', () => {
    let state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-12' },
      { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-23' },
      { type: 'press_power' },
    ]);
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    state = doAction(state, { type: 'close_crash_cart' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual');
    state = command(state, 'sudo nmcli con up eth0');
    expect(ping(state, '10.20.30.42').success).toBe(false);
    state = command(state, 'laptop');
    state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-nic1' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-24' });
    expect(ping(state, '10.20.30.42').success).toBe(true);
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(false);
  });

  it('does not warn when both new-server PSUs are plugged into one PDU', () => {
    const state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
      { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-a-outlet-8' },
    ]);
    expect(state.incidents).toHaveLength(0);
    expect(state.events ?? []).not.toContainEqual(expect.objectContaining({ type: 'warning' }));
  });

  it('replays each successful runCommand action to the same state', () => {
    const state = configured();
    const result = runCommand(state, 'server');
    expect(result.ok).toBe(true);
    expect(result.action).toBeDefined();
    const replayed = apply(state, result.action as Action);
    expect(replayed.ok).toBe(true);
    expect(replayed.state).toEqual(result.state);
  });

  it('connects a PSU when the PDU outlet is selected first', () => {
    let state = actions([...mount(14)]);
    state = doAction(state, { type: 'connect_cable', first: 'pdu-a-outlet-7', second: 'srv-app02-psu1' });
    expect(state.cables['srv-app02-psu1'].connectedTo).toBe('pdu-a-outlet-7');
  });

  it('derives production power from actual PSU feeds', () => {
    expect(devicePowerState(initial(), 'srv-fs01')).toBe(true);
    let state = doAction(initial(), { type: 'disconnect_cable', cableId: 'fs01-psu1' });
    expect(devicePowerState(state, 'srv-fs01')).toBe(true);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-psu2' });
    expect(devicePowerState(state, 'srv-fs01')).toBe(false);
  });

  it('keeps a production network incident after the link is restored', () => {
    let state = doAction(initial(), { type: 'disconnect_cable', cableId: 'fs01-nic1' });
    expect(ping(state, '10.20.30.11').success).toBe(false);
    state = doAction(state, { type: 'connect_cable', first: 'sw-core-port-10', second: 'fs01-nic1' });
    expect(ping(state, '10.20.30.11').success).toBe(true);
    expect(state.incidents.some((incident) => incident.code === 'production-network-unplugged')).toBe(true);
  });

  it('accepts nmcli properties in any order and across multiple commands', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.method manual ipv4.gateway 10.20.30.1');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    expect(state.dataProfile).toMatchObject({ method: 'manual', gateway: '10.20.30.1', ip: '10.20.30.42', prefix: 24 });
    expect(state.dataIp.ip).toBeUndefined();
  });

  it('restores a saved profile after reboot but drops a temporary address', () => {
    let state = configured();
    state = command(state, 'server');
    state = command(state, 'sudo reboot');
    expect(state.dataIp).toMatchObject({ ip: '10.20.30.42', persistent: true });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.43/24 dev eth0');
    state = command(state, 'sudo reboot');
    expect(state.dataIp.ip).toBe('10.20.30.42');
  });

  it('does not fabricate a default route after ip addr add', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    expect(runCommand(state, 'ip route').output).not.toContain('default via');
  });

  it('uses timeout-style output for ping failures without a diagnosis', () => {
    const result = runCommand(initial(), 'ping 10.20.99.42');
    expect(result.output).toMatch(/timed out|unreachable/i);
    expect(result.output).not.toMatch(/cổng|VLAN|gateway|phiếu/i);
  });

  it('records a duplicate when a configured IP equals a gateway', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.1/24', gateway: '10.20.99.1' });
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
    expect(ping(state, '10.20.99.1').success).toBe(true);
  });

  it('rejects the removed public set_data_ip action', () => {
    expect(isAction({ type: 'set_data_ip', ip: '10.20.30.42/24', gateway: '10.20.30.1', persistent: true })).toBe(false);
  });

  it('exposes correct labels for all existing production cables', () => {
    const state = initial();
    expect(state.cables['fs01-nic1'].label).toBe('SRV-FS01:NIC1 > SW-CORE:10');
    expect(state.cables['db01-psu2'].label).toBe('SRV-DB01:PSU2 > PDU B:2');
  });

  it('allows a shutdown cable connection but keeps the link down', () => {
    let state = actions([...mount(14)]);
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-14' });
    expect(state.cables['srv-app02-bmc'].connectedTo).toBe('sw-mgmt-port-14');
    expect(linkStatus(state, 'srv-app02-bmc').up).toBe(false);
  });

  it('requires an active saved profile for the Mạng criterion', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    state = command(state, 'laptop');
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'network')?.passed).toBe(false);
  });

  it('keeps the production safety criterion clean after a new-server mistake', () => {
    let state = actions([
      ...mount(14),
      { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-core-port-23' },
    ]);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(true);
  });

  it('keeps live state equal to replayed command state after a messy sequence', () => {
    let state = initial();
    const log: Action[] = [];
    const run = (action: Action) => {
      const result = apply(state, action);
      expect(result.ok).toBe(true);
      state = result.state;
      log.push(action);
    };
    mount(16).forEach(run);
    run({ type: 'connect_cable', first: 'sw-core-port-23', second: 'srv-app02-nic1' });
    run({ type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    run({ type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' });
    run({ type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-13' });
    run({ type: 'press_power' });
    run({ type: 'open_crash_cart' });
    run({ type: 'set_bmc_ip', ip: '192.168.99.42/24', gateway: '192.168.99.1' });
    const replay = replayProgress({ version: 1, actions: log });
    expect(replay.valid).toBe(true);
    expect(replay.state).toEqual(state);
  });

  it('reports all six criteria after the full correct path is closed', () => {
    const result = apply(labeled(), { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(result.ok).toBe(true);
    const evaluation = evaluate(result.state);
    expect(evaluation.criteria).toHaveLength(6);
    expect(evaluation.criteria.every((criterion) => criterion.passed)).toBe(true);
    expect(evaluation.passed).toBe(true);
  });
});
