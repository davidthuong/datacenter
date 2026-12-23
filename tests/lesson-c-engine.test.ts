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
import type { Action, RackPost, State } from '../src/lessons/c/types';

const initial = () => createState();
const doAction = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};
const command = (state: State, line: string): State => {
  const result = runCommand(state, line);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};
const actions = (items: Action[]): State => items.reduce(doAction, initial());

const railNuts = (u = 14): Array<Extract<Action, { type: 'place_nut' }>> => ([
  ['front-left', 1], ['front-left', 3], ['rear-left', 1], ['rear-left', 3],
] as Array<[RackPost, 1 | 3]>).map(([post, hole]) => ({ type: 'place_nut', post, u, hole }));
const earNuts = (): Action[] => [
  { type: 'place_nut', post: 'front-left', u: 15, hole: 2 },
  { type: 'place_nut', post: 'front-right', u: 15, hole: 2 },
];
const prepareRails = (leftU = 14, rightU = leftU): State => {
  let state = actions(railNuts(leftU));
  state = railNuts(rightU).map((action) => ({ ...action, post: action.post.replace(/left$/, 'right') as RackPost })).reduce(doAction, state);
  state = doAction(state, { type: 'attach_rail', side: 'left', u: leftU });
  state = doAction(state, { type: 'attach_rail', side: 'right', u: rightU });
  return state;
};
const railsOut = (): State => {
  let state = prepareRails();
  state = doAction(state, { type: 'call_helper' });
  state = doAction(state, { type: 'lift_server' });
  return doAction(state, { type: 'seat_server' });
};
const mechanicalIn = (withEars = false, withEarNuts = withEars): State => {
  let state = prepareRails();
  if (withEarNuts) state = earNuts().reduce(doAction, state);
  state = doAction(state, { type: 'call_helper' });
  state = doAction(state, { type: 'lift_server' });
  state = doAction(state, { type: 'seat_server' });
  state = doAction(state, { type: 'slide_server', to: 'in' });
  if (withEars) {
    state = doAction(state, { type: 'fasten_ear', side: 'left' });
    state = doAction(state, { type: 'fasten_ear', side: 'right' });
  }
  return state;
};
const completeHardware = (): State => actions([
  ...railNuts(),
  ...railNuts().map((action) => ({ ...action, post: action.post.replace(/left$/, 'right') as RackPost })),
  { type: 'attach_rail', side: 'left', u: 14 },
  { type: 'attach_rail', side: 'right', u: 14 },
  ...earNuts(),
  { type: 'call_helper' },
  { type: 'lift_server' },
  { type: 'seat_server' },
  { type: 'slide_server', to: 'in' },
  { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-12' },
  { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-24' },
]);
const configured = (): State => {
  let state = doAction(completeHardware(), { type: 'press_power' });
  state = doAction(state, { type: 'open_crash_cart' });
  state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
  state = doAction(state, { type: 'close_crash_cart' });
  state = command(state, 'server');
  state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual');
  state = command(state, 'sudo nmcli con up eth0');
  return command(state, 'laptop');
};
const labeled = (): State => {
  let state = configured();
  const labels = {
    'srv-app02-psu1': 'SRV-APP02:PSU1 > PDU A:7',
    'srv-app02-psu2': 'SRV-APP02:PSU2 > PDU B:7',
    'srv-app02-bmc': 'SRV-APP02:BMC > SW-MGMT:12',
    'srv-app02-nic1': 'SRV-APP02:NIC1 > SW-CORE:24',
  };
  for (const cable of Object.keys(labels) as Array<keyof typeof labels>) state = doAction(state, { type: 'select_cable_label', cableId: cable, label: labels[cable] });
  return doAction(state, { type: 'select_server_label', label: 'SRV-APP02' });
};

describe('Lesson C mechanical rack workflow', () => {
  it('starts with the stated rack and exposes the new physical state', () => {
    const state = initial();
    expect(occupantAtU(state, 1)).toBe('ups-01');
    expect(occupantAtU(state, 14)).toBeUndefined();
    expect(state.nuts['front-left:14:1']).toBeUndefined();
    expect(state.nuts['front-right:14:1']).toBeUndefined();
    expect(state.nuts['rear-left:14:1']).toBeUndefined();
    expect(state.nuts['rear-right:14:1']).toBeUndefined();
    expect(state.rails).toEqual({});
    expect(state.serverPosition).toBe('cart');
    expect(state.helperPresent).toBe(false);
    expect(state.ears).toEqual({ left: false, right: false });
  });

  it('accepts only exact new action shapes and rejects removed actions', () => {
    expect(isAction({ type: 'place_nut', post: 'front-left', u: 14, hole: 1 })).toBe(true);
    expect(isAction({ type: 'attach_rail', side: 'left', u: 14 })).toBe(true);
    expect(isAction({ type: 'slide_server', to: 'in' })).toBe(true);
    expect(isAction({ type: 'power_off' })).toBe(true);
    expect(isAction({ type: 'install_rails', startU: 14 })).toBe(false);
    expect(isAction({ type: 'mount_server', startU: 14 })).toBe(false);
    expect(isAction({ type: 'place_nut', post: 'front-left', u: 14, hole: 1, extra: true })).toBe(false);
  });

  it('does not mutate the input state on successful actions', () => {
    const state = initial();
    const before = structuredClone(state);
    apply(state, { type: 'place_nut', post: 'front-left', u: 14, hole: 1 });
    expect(state).toEqual(before);
  });

  it('places a cage nut, rejects duplicates, and rejects missing removal', () => {
    let state = doAction(initial(), { type: 'place_nut', post: 'front-left', u: 14, hole: 1 });
    expect(state.nuts['front-left:14:1']).toBe(true);
    expect(apply(state, { type: 'place_nut', post: 'front-left', u: 14, hole: 1 }).ok).toBe(false);
    expect(apply(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 2 }).ok).toBe(false);
  });

  it('rejects cage nuts on a U occupied by another device', () => {
    const result = apply(initial(), { type: 'place_nut', post: 'front-left', u: 10, hole: 1 });
    expect(result.ok).toBe(false);
    expect(result.output).toContain('thiết bị');
  });

  it('requires both front and rear cage nuts at holes 1 and 3 for each rail', () => {
    let state = doAction(initial(), { type: 'place_nut', post: 'front-left', u: 14, hole: 1 });
    const result = apply(state, { type: 'attach_rail', side: 'left', u: 14 });
    expect(result.ok).toBe(false);
    expect(result.output).toContain('Vít không bắt được ray của SRV-APP02: thiếu cage nut tại lỗ bắt ray.');
    state = actions(railNuts());
    expect(apply(state, { type: 'attach_rail', side: 'left', u: 14 }).ok).toBe(true);
  });

  it('allows the two rails to be attached at different empty U positions', () => {
    const state = prepareRails(14, 16);
    expect(state.rails).toEqual({ left: 14, right: 16 });
  });

  it('rejects rail positions outside the rack or overlapping a device', () => {
    expect(apply(initial(), { type: 'attach_rail', side: 'left', u: 24 }).ok).toBe(false);
    const state = actions(railNuts(9));
    expect(apply(state, { type: 'attach_rail', side: 'left', u: 9 }).ok).toBe(false);
  });

  it('requires two aligned rails before seating the held server', () => {
    let state = doAction(initial(), { type: 'call_helper' });
    state = doAction(state, { type: 'lift_server' });
    expect(apply(state, { type: 'seat_server' }).ok).toBe(false);
    state = prepareRails(14, 16);
    state = doAction(state, { type: 'lift_server' });
    const result = apply(state, { type: 'seat_server' });
    expect(result.ok).toBe(false);
    expect(result.output).toContain('hai ray chưa đủ hoặc lệch nhau');
  });

  it('records lifted-alone once and makes An toàn fail', () => {
    const state = doAction(initial(), { type: 'lift_server' });
    expect(state.serverPosition).toBe('held');
    expect(state.incidents.filter((incident) => incident.code === 'lifted-alone')).toHaveLength(1);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
    const again = apply(state, { type: 'lift_server' });
    expect(again.ok).toBe(false);
  });

  it('does not record a lifting incident with a helper and can return the server to the cart', () => {
    let state = doAction(initial(), { type: 'call_helper' });
    state = doAction(state, { type: 'lift_server' });
    expect(state.incidents).toHaveLength(0);
    state = doAction(state, { type: 'return_server' });
    expect(state.serverPosition).toBe('cart');
  });

  it('seats the server pulled out and exposes its two rack occupants', () => {
    const state = railsOut();
    expect(state.serverPosition).toBe('rails-out');
    expect(state.mounted).toBe(false);
    expect(occupantAtU(state, 14)).toBe('srv-app02');
    expect(occupantAtU(state, 15)).toBe('srv-app02');
  });

  it('slides in and out with the physical preconditions', () => {
    let state = doAction(railsOut(), { type: 'slide_server', to: 'in' });
    expect(state.serverPosition).toBe('rails-in');
    expect(state.mounted).toBe(true);
    state = doAction(state, { type: 'slide_server', to: 'out' });
    expect(state.serverPosition).toBe('rails-out');
  });

  it('rejects sliding out with a fastened ear or any server cable', () => {
    let state = mechanicalIn(true);
    expect(apply(state, { type: 'slide_server', to: 'out' }).ok).toBe(false);
    state = mechanicalIn();
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    expect(apply(state, { type: 'slide_server', to: 'out' }).ok).toBe(false);
  });

  it('fastens ears only with the U+1 front cage nuts and protects their screws', () => {
    let state = prepareRails();
    state = doAction(state, { type: 'place_nut', post: 'front-left', u: 15, hole: 2 });
    state = doAction(state, { type: 'call_helper' });
    state = doAction(state, { type: 'lift_server' });
    state = doAction(state, { type: 'seat_server' });
    state = doAction(state, { type: 'slide_server', to: 'in' });
    expect(apply(state, { type: 'fasten_ear', side: 'left' }).ok).toBe(true);
    state = doAction(state, { type: 'fasten_ear', side: 'left' });
    expect(state.ears.left).toBe(true);
    expect(apply(state, { type: 'remove_nut', post: 'front-left', u: 15, hole: 2 }).ok).toBe(false);
    expect(apply(state, { type: 'remove_nut', post: 'front-left', u: 15, hole: 2 }).output).toContain('mở vít tai trước');
    state = doAction(state, { type: 'unfasten_ear', side: 'left' });
    state = doAction(state, { type: 'remove_nut', post: 'front-left', u: 15, hole: 2 });
    expect(state.nuts['front-left:15:2']).toBeUndefined();
  });

  it('does not detach a rail while the server is on the rails and unseats back to held', () => {
    let state = railsOut();
    expect(apply(state, { type: 'detach_rail', side: 'left' }).ok).toBe(false);
    state = doAction(state, { type: 'unseat_server' });
    expect(state.serverPosition).toBe('held');
    expect(occupantAtU(state, 14)).toBeUndefined();
    state = doAction(state, { type: 'return_server' });
    expect(state.serverPosition).toBe('cart');
    expect(doAction(state, { type: 'detach_rail', side: 'left' }).rails.left).toBeUndefined();
  });

  it('locks rail cage nuts while the rail screw is installed', () => {
    let state = prepareRails();
    expect(apply(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 1 }).ok).toBe(false);
    expect(apply(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 1 }).output).toContain('tháo ray trước');
    state = doAction(state, { type: 'detach_rail', side: 'left' });
    state = doAction(state, { type: 'remove_nut', post: 'front-left', u: 14, hole: 1 });
    expect(state.nuts['front-left:14:1']).toBeUndefined();
  });

  it('records an unseat-alone incident with the same safety consequence as lifting alone', () => {
    let state = railsOut();
    state.helperPresent = false;
    state = doAction(state, { type: 'unseat_server' });
    expect(state.incidents.filter((incident) => incident.code === 'lifted-alone')).toHaveLength(1);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
  });
});

describe('Lesson C cabling, power, and network', () => {
  it('requires rails-in before new-server cabling or power', () => {
    let state = railsOut();
    expect(apply(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' }).ok).toBe(false);
    expect(apply(state, { type: 'press_power' }).ok).toBe(false);
    state = doAction(state, { type: 'slide_server', to: 'in' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    expect(connectedTo(state, 'srv-app02-psu1')).toBe('pdu-a-outlet-7');
  });

  it('allows a network cable on any free switch port and leaves bad links down', () => {
    let state = mechanicalIn();
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-23' });
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(true);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'srv-app02-nic1' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-25' });
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(false);
  });

  it('boots with one PSU but fails redundancy until feeds are split across PDUs', () => {
    let state = mechanicalIn();
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    state = doAction(state, { type: 'press_power' });
    expect(state.poweredOn).toBe(true);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'power-redundancy')?.passed).toBe(false);
  });

  it('powers off separately and drops only the active temporary data address', () => {
    let state = configured();
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.43/24 dev eth0');
    expect(state.dataIp.ip).toBe('10.20.30.43');
    expect(state.dataIp.persistent).toBe(false);
    expect(state.dataProfile.ip).toBe('10.20.30.42');
    state = doAction(state, { type: 'power_off' });
    expect(state.poweredOn).toBe(false);
    expect(state.dataIp.ip).toBeUndefined();
    expect(state.dataProfile.ip).toBe('10.20.30.42');
    expect(state.console).toBe('laptop');
  });

  it('does not toggle power when press_power is replayed while already on', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    const repeated = apply(state, { type: 'press_power' });
    expect(repeated.ok).toBe(true);
    expect(repeated.state.poweredOn).toBe(true);
  });

  it('brings BMC standby reachability before the power button', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' });
    expect(ping(state, '10.20.99.42', 'laptop').success).toBe(true);
    expect(state.poweredOn).toBe(false);
  });

  it('accepts only well-formed IPs and records duplicate IP incidents', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'open_crash_cart' });
    expect(apply(state, { type: 'set_bmc_ip', ip: '10.20.99.999/24', gateway: '10.20.99.1' }).ok).toBe(false);
    state = doAction(state, { type: 'set_bmc_ip', ip: '10.20.30.11/24', gateway: '10.20.30.1' });
    expect(state.incidents.some((incident) => incident.code === 'duplicate-ip')).toBe(true);
    expect(ping(state, '10.20.30.11').success).toBe(false);
  });

  it('keeps nmcli profile edits separate from active data configuration and persists con up', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.method manual ipv4.gateway 10.20.30.1');
    state = command(state, 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24');
    expect(state.dataIp.ip).toBeUndefined();
    state = command(state, 'sudo nmcli con up eth0');
    expect(state.dataIp.persistent).toBe(true);
    expect(ping(state, '10.20.30.42', 'laptop').success).toBe(true);
  });

  it('loses an ip addr add address on reboot but keeps the nmcli profile', () => {
    let state = completeHardware();
    state = doAction(state, { type: 'press_power' });
    state = command(state, 'server');
    state = command(state, 'sudo ip addr add 10.20.30.42/24 dev eth0');
    expect(state.dataIp.persistent).toBe(false);
    state = command(state, 'sudo reboot');
    expect(state.dataIp.ip).toBeUndefined();
  });

  it('derives endpoint and link selectors from actual cable connections', () => {
    const state = completeHardware();
    expect(outletConnection(state, 'pdu-a-outlet-7')).toBe('srv-app02-psu1');
    expect(portConnection(state, 'sw-core-port-24')).toBe('srv-app02-nic1');
    expect(linkStatus(state, 'srv-app02-nic1').up).toBe(true);
  });
});

describe('Lesson C evaluation, hints, and replay', () => {
  it('provides three hints per mechanical step, with level one avoiding redundancy', () => {
    expect(hints(initial())).toHaveLength(3);
    expect(hints(initial())[0]).not.toMatch(/PDU|dự phòng/i);
    expect(hints(mechanicalIn()).some((hint) => /tai|cage nut/i.test(hint))).toBe(true);
  });

  it('passes installation only at U14 with rails-in, ears, and power', () => {
    let state = mechanicalIn(true);
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' });
    state = doAction(state, { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' });
    state = doAction(state, { type: 'press_power' });
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'installation')?.passed).toBe(true);
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'installation')?.reasons[0]).toContain('hai tai');
  });

  it('requires labels and notes before a closed ticket can pass', () => {
    const state = labeled();
    expect(apply(state, { type: 'close_ticket', notes: '' }).ok).toBe(false);
    const closed = doAction(state, { type: 'close_ticket', notes: 'Đã lắp và kiểm tra theo phiếu.' });
    expect(isClosed(closed)).toBe(true);
    expect(evaluate(closed).criteria).toHaveLength(6);
    expect(evaluate(closed).passed).toBe(false);
  });

  it('replays a valid new action log and rejects removed or malformed actions', () => {
    const log: Action[] = [
      { type: 'place_nut', post: 'front-left', u: 14, hole: 1 },
      { type: 'place_nut', post: 'rear-left', u: 14, hole: 1 },
    ];
    const replay = replayProgress({ version: 1, actions: log });
    expect(replay.valid).toBe(true);
    expect(replay.state.nuts['rear-left:14:1']).toBe(true);
    expect(replayProgress({ version: 1, actions: [{ type: 'install_rails', startU: 14 }] }).valid).toBe(false);
    expect(replayProgress({ version: 2, actions: log }).valid).toBe(false);
  });

  it('keeps production safety clean when only the new server is mis-cabled', () => {
    const state = doAction(mechanicalIn(), { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-core-port-23' });
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(true);
  });

  it('records production incidents only when a running device loses all power or network', () => {
    let state = doAction(initial(), { type: 'disconnect_cable', cableId: 'fs01-psu1' });
    expect(state.incidents).toHaveLength(0);
    state = doAction(state, { type: 'disconnect_cable', cableId: 'fs01-psu2' });
    expect(state.incidents.some((incident) => incident.code === 'production-power-unplugged')).toBe(true);
    expect(devicePowerState(state, 'srv-fs01')).toBe(false);
  });

  it('supports console commands and refuses unsupported commands', () => {
    let state = doAction(completeHardware(), { type: 'press_power' });
    state = command(state, 'server');
    expect(prompt(state)).toContain('SRV-APP02');
    expect(runCommand(state, 'help').output).toContain('nmcli');
    const rejected = runCommand(initial(), 'rm -rf /');
    expect(rejected.ok).toBe(false);
    expect(rejected.state).toEqual(initial());
  });
});
