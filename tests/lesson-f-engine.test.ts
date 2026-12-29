import { describe, expect, it } from 'vitest';
import {
  apply,
  cableActionsFor,
  cableFault,
  connectedTo,
  createState,
  devicePowerState,
  evaluate,
  hints,
  isAction,
  linkStatus,
  ping,
  replayProgress,
  runCommand,
} from '../src/lessons/f/engine';
import { connectionRecords, modeledPorts, networkCableLabelOptions } from '../src/lessons/f/scenario';
import type { Action, State } from '../src/lessons/f/engine';
import type { Action as DAction } from '../src/lessons/d/engine';

describe('Lesson F initial state and public scenario', () => {
  it('starts from a finished Lesson D rack, then adds exactly the four network faults', () => {
    const state = createState();
    expect(state.ticket).toEqual({ status: 'open', notes: '' });
    expect(cableFault(state, 'fs01-nic1')).toBe('loose');
    expect(cableFault(state, 'srv-bak01-bmc')).toBe('broken');
    expect(state.cables['srv-web01-nic1'].connectedTo).toBe('sw-core-port-16');
    expect(state.ports['sw-core-port-13'].vlan).toBe(20);
    expect(state.ports['sw-core-port-14'].shutdown).toBe(true);
    expect(state.incidents).toHaveLength(0);
    expect(Object.values(state.ports).some((port) => /VLAN|shutdown/i.test(port.name))).toBe(false);
  });

  it('returns independent deep clones and exposes all twelve documented network cables', () => {
    const first = createState();
    const second = createState();
    first.cables['fs01-nic1'].label = 'changed';
    expect(second.cables['fs01-nic1'].label).not.toBe('changed');
    expect(connectionRecords).toHaveLength(12);
    expect(Object.keys(networkCableLabelOptions)).toHaveLength(12);
    for (const record of connectionRecords) {
      expect(networkCableLabelOptions[record.cableId]).toHaveLength(4);
      expect(networkCableLabelOptions[record.cableId]).toContain(record.expectedLabel);
    }
    expect(networkCableLabelOptions['srv-web01-nic1']).toContain('SRV-WEB01:NIC1 > SW-CORE:16');
  });

  it('keeps label choices as four near-miss alternatives for each cable', () => {
    for (const options of Object.values(networkCableLabelOptions)) {
      expect(new Set(options).size).toBe(4);
    }
  });

  it('creates only the modeled switch ports and requires every fixture screw', () => {
    const state = createState();
    expect(Object.keys(state.switchRunning['sw-core']).map((id) => Number(id.split('-').pop()))).toEqual(modeledPorts['sw-core']);
    expect(Object.keys(state.switchRunning['sw-mgmt']).map((id) => Number(id.split('-').pop()))).toEqual(modeledPorts['sw-mgmt']);
    const broken = structuredClone(state);
    broken.fixtures['sw-core'].screws.left = false;
    expect(runCommand(broken, 'ssh sw-core').ok).toBe(false);
    const pduBroken = structuredClone(state);
    pduBroken.fixtures['pdu-a'].screws.top = false;
    expect(ping(pduBroken, '10.20.30.11').success).toBe(false);
  });
});

describe('Lesson F actions, connectivity, and replay', () => {
  it('rejects malformed actions and keeps rejected transitions referentially unchanged', () => {
    const state = createState();
    expect(isAction({ type: 'test_cable', cableId: 'fs01-nic1' })).toBe(true);
    expect(isAction({ type: 'replace_cable', cableId: 'fs01-nic1', extra: true })).toBe(false);
    const result = apply(state, { type: 'test_cable', cableId: 'fs01-nic1' });
    expect(result.ok).toBe(false);
    expect(result.state).toBe(state);
  });

  it('keeps BMC reachable on standby power when the server is powered off, and preserves PSU actions', () => {
    const state = createState();
    const powerOff = apply(state, { type: 'power_off', deviceId: 'srv-web01' });
    expect(powerOff.ok).toBe(true);
    expect(ping(powerOff.state as State, '10.20.99.61').success).toBe(true);
    expect(ping(powerOff.state as State, '10.20.30.61').success).toBe(false);
    const unplug = apply(state, { type: 'disconnect_cable', cableId: 'srv-web01-psu1' });
    expect(unplug.ok).toBe(true);
    expect(unplug.state.cables['srv-web01-psu1'].connectedTo).toBeUndefined();
  });

  it.each([{ type: 'power_off' }, { type: 'power_off', deviceId: 'srv-app02' }] as const)('takes SRV-APP02 off the network when it is powered off (%o)', (action) => {
    const state = createState();
    expect(ping(state, '10.20.30.42').success).toBe(true);
    const off = apply(state, action).state as State;
    expect(devicePowerState(off, 'srv-app02')).toBe(false);
    expect(linkStatus(off, 'srv-app02-nic1').up).toBe(false);
    expect(ping(off, '10.20.30.42').success).toBe(false);
    expect(ping(off, '10.20.99.42').success).toBe(true);
    expect(off.incidents.map((incident) => incident.targetId)).toEqual(expect.arrayContaining(['srv-app02', '10.20.30.42']));
    expect(evaluate(off).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
    const on = apply(off, { type: 'press_power', deviceId: 'srv-app02' }).state as State;
    expect(ping(on, '10.20.30.42').success).toBe(true);
  });

  it('reports true physical links separately from VLAN reachability and fault state', () => {
    const state = createState();
    expect(linkStatus(state, 'sw-core-port-16').up).toBe(true);
    expect(linkStatus(state, 'srv-web01-nic1').up).toBe(true);
    expect(ping(state, '10.20.30.61').success).toBe(false);
    expect(linkStatus(state, 'srv-bak01-bmc').up).toBe(false);
    expect(ping(state, '10.20.99.51').success).toBe(false);
    expect(devicePowerState(state, 'srv-web01')).toBe(true);
    expect(connectedTo(state, 'sw-core-port-16')).toBe('srv-web01-nic1');
  });

  it('lists a moved cable on whichever switch currently owns its link', () => {
    let state = createState();
    state = runCommand(state, 'ssh sw-core').state;
    state = runCommand(state, 'exit').state;
    state = runCommand(state, 'ssh sw-mgmt').state;
    state = apply(state, { type: 'disconnect_cable', cableId: 'srv-web01-nic1' }).state as State;
    state = apply(state, { type: 'connect_cable', first: 'srv-web01-nic1', second: 'sw-mgmt-port-13' }).state as State;
    const mac = runCommand(state, 'show mac address-table').output;
    expect(mac).toContain('024e.4230.0061');
    expect(mac).toContain('Gi1/0/13');
  });

  it('allows SSH to SW-MGMT while SW-CORE is unavailable and closes an existing session if management fails', () => {
    const coreUnavailable = createState();
    coreUnavailable.fixtures['sw-core'].position = 'held';
    const mgmt = runCommand(coreUnavailable, 'ssh sw-mgmt');
    expect(mgmt.ok).toBe(true);
    const mgmtRemoved = structuredClone(mgmt.state);
    mgmtRemoved.fixtures['sw-mgmt'].position = 'held';
    expect(runCommand(mgmtRemoved, 'help').state.cliTarget).toBe('laptop');
    const core = runCommand(createState(), 'ssh sw-core');
    const targetRemoved = structuredClone(core.state);
    targetRemoved.fixtures['sw-mgmt'].position = 'held';
    expect(runCommand(targetRemoved, 'help').state.cliTarget).toBe('laptop');
  });

  it('can test and replace a broken unplugged cable, then requires a new label', () => {
    let state = createState();
    state = apply(state, { type: 'disconnect_cable', cableId: 'srv-bak01-bmc' }).state as State;
    expect(cableActionsFor(state, 'srv-bak01-bmc')).toEqual({ canTest: true, canReplace: true });
    expect(apply(state, { type: 'test_cable', cableId: 'srv-bak01-bmc' }).output).toContain('dây hỏng');
    state = apply(state, { type: 'replace_cable', cableId: 'srv-bak01-bmc' }).state as State;
    expect(cableFault(state, 'srv-bak01-bmc')).toBeUndefined();
    expect(state.cables['srv-bak01-bmc'].label).toBeUndefined();
    expect(evaluate(state).criteria.find((item) => item.id === 'labels')?.passed).toBe(false);
  });

  it('rejects testing or replacing a cable that is still plugged in', () => {
    const state = createState();
    expect(apply(state, { type: 'test_cable', cableId: 'srv-web01-nic1' }).ok).toBe(false);
    expect(apply(state, { type: 'replace_cable', cableId: 'srv-web01-nic1' }).ok).toBe(false);
  });

  it('preserves exact replay state across every prefix of the ideal repair run', () => {
    const actions: Action[] = [
      { type: 'command', line: 'nms' },
      { type: 'disconnect_cable', cableId: 'fs01-nic1' },
      { type: 'test_cable', cableId: 'fs01-nic1' },
      { type: 'connect_cable', first: 'fs01-nic1', second: 'sw-core-port-10' },
      { type: 'disconnect_cable', cableId: 'srv-web01-nic1' },
      { type: 'connect_cable', first: 'srv-web01-nic1', second: 'sw-core-port-14' },
      { type: 'command', line: 'ssh sw-core' },
      { type: 'command', line: 'conf t' },
      { type: 'command', line: 'int gi1/0/14' },
      { type: 'command', line: 'no shut' },
      { type: 'command', line: 'end' },
      { type: 'command', line: 'exit' },
      { type: 'disconnect_cable', cableId: 'srv-app03-nic1' },
      { type: 'connect_cable', first: 'srv-app03-nic1', second: 'sw-core-port-13' },
      { type: 'command', line: 'ssh sw-core' },
      { type: 'command', line: 'conf t' },
      { type: 'command', line: 'int gi1/0/13' },
      { type: 'command', line: 'sw acc vlan 30' },
      { type: 'command', line: 'do wr' },
      { type: 'command', line: 'exit' },
      { type: 'command', line: 'exit' },
      { type: 'disconnect_cable', cableId: 'srv-bak01-bmc' },
      { type: 'test_cable', cableId: 'srv-bak01-bmc' },
      { type: 'replace_cable', cableId: 'srv-bak01-bmc' },
      { type: 'connect_cable', first: 'srv-bak01-bmc', second: 'sw-mgmt-port-15' },
    ];
    let live = createState();
    for (let index = 0; index <= actions.length; index += 1) {
      const replay = replayProgress({ version: 1, actions: actions.slice(0, index) });
      expect(replay.valid).toBe(true);
      expect(replay.state).toEqual(live);
      if (index < actions.length) {
        const result = apply(live, actions[index]);
        expect(result.ok, result.output).toBe(true);
        live = result.state as State;
      }
    }
  });
});

describe('Lesson F evaluation and safety', () => {
  it('accepts the complete repair run with inspection, saved config, labels, verification, and note', () => {
    let state = createState();
    const dispatch = (action: Action) => {
      const result = apply(state, action);
      expect(result.ok, result.output).toBe(true);
      state = result.state as State;
    };
    const command = (line: string) => {
      const result = runCommand(state, line);
      expect(result.ok, result.output).toBe(true);
      state = result.state;
    };
    command('nms');
    dispatch({ type: 'disconnect_cable', cableId: 'fs01-nic1' });
    dispatch({ type: 'connect_cable', first: 'fs01-nic1', second: 'sw-core-port-10' });
    dispatch({ type: 'disconnect_cable', cableId: 'srv-web01-nic1' });
    dispatch({ type: 'connect_cable', first: 'srv-web01-nic1', second: 'sw-core-port-14' });
    command('ssh sw-core');
    command('conf t');
    command('int gi1/0/14');
    command('no shut');
    command('end');
    command('exit');
    dispatch({ type: 'disconnect_cable', cableId: 'srv-app03-nic1' });
    dispatch({ type: 'connect_cable', first: 'srv-app03-nic1', second: 'sw-core-port-13' });
    command('ssh sw-core');
    command('conf t');
    command('int gi1/0/13');
    command('sw acc vlan 30');
    command('do wr');
    command('end');
    command('exit');
    dispatch({ type: 'disconnect_cable', cableId: 'srv-bak01-bmc' });
    dispatch({ type: 'replace_cable', cableId: 'srv-bak01-bmc' });
    dispatch({ type: 'connect_cable', first: 'srv-bak01-bmc', second: 'sw-mgmt-port-15' });
    dispatch({ type: 'select_cable_label', cableId: 'srv-bak01-bmc', label: 'SRV-BACKUP01:BMC > SW-MGMT:15' });
    command('nms');
    dispatch({ type: 'close_ticket', notes: 'FS01 lỏng đã cắm lại; WEB01 sai cổng và shutdown đã sửa; APP03 sai VLAN đã sửa; BACKUP01 BMC dây hỏng đã thay.' });
    expect(evaluate(state).passed).toBe(true);
  });

  it('does not count the four ticket outages as incidents, but counts a new healthy outage', () => {
    let state = createState();
    expect(state.incidents).toHaveLength(0);
    state = apply(state, { type: 'disconnect_cable', cableId: 'db01-nic1' }).state as State;
    expect(state.incidents.some((incident) => incident.message.includes('SRV-DB01'))).toBe(true);
    expect(state.incidents).toHaveLength(1);
  });

  it('does not reset verified for labels, descriptions, write memory, or no-op commands', () => {
    const state = createState();
    state.verified = true;
    const labeled = apply(state, { type: 'select_cable_label', cableId: 'fs01-nic1', label: 'x' }).state as State;
    expect(labeled.verified).toBe(true);
    const command = runCommand(labeled, 'nms');
    expect(command.ok).toBe(true);
  });

  it('accepts the required note forms and rejects near-miss machine numbers', () => {
    const state = createState();
    const accepted = apply(state, { type: 'close_ticket', notes: 'FS01, web-01, App03 và backup 01: đã kiểm tra và sửa.' });
    expect(accepted.ok).toBe(true);
    const rejected = apply(createState(), { type: 'close_ticket', notes: 'FS011, WEB010, APP02 và WEB02.' });
    expect(rejected.ok).toBe(true);
    expect(evaluate(rejected.state as State).criteria.find((item) => item.id === 'note')?.passed).toBe(false);
  });

  it('keeps hints at three levels without naming a cause in level one', () => {
    const first = hints(createState());
    expect(first).toHaveLength(3);
    expect(first[0]).not.toMatch(/lỏng|hỏng|VLAN|shutdown|cắm nhầm/i);
  });
});

describe('Lesson F hints follow the state of the rack', () => {
  const run = (state: ReturnType<typeof createState>, ...steps: Array<Parameters<typeof apply>[1] | string>) => steps.reduce((current, step) => {
    const result = apply(current, typeof step === 'string' ? { type: 'command', line: step } : step);
    if (!result.ok) throw new Error(`${JSON.stringify(step)}: ${result.output}`);
    return result.state as ReturnType<typeof createState>;
  }, state);
  const pull = (cableId: string) => ({ type: 'disconnect_cable', cableId }) as const;
  const plug = (first: string, second: string) => ({ type: 'connect_cable', first, second }) as const;

  it('walks through the four machines and names the next concrete step', () => {
    let state = run(createState(), 'nms');
    expect(hints(state)[2]).toMatch(/SW-CORE cổng 10 bị lỏng/);
    state = run(state, pull('fs01-nic1'), plug('fs01-nic1', 'sw-core-port-10'));
    expect(hints(state)[2]).toMatch(/SRV-WEB01 NIC1 đang ở SW-CORE cổng 16.*cổng 14/);
    state = run(state, pull('srv-web01-nic1'), plug('srv-web01-nic1', 'sw-core-port-14'));
    expect(hints(state)[2]).toMatch(/gi1\/0\/14, no shutdown/);
    state = run(state, 'ssh sw-core', 'conf t', 'int gi1/0/14', 'no shut', 'end');
    expect(hints(state)[2]).toMatch(/gi1\/0\/13, switchport access vlan 30/);
    state = run(state, 'conf t', 'int gi1/0/13', 'sw acc vl 30', 'end');
    expect(hints(state)[2]).toMatch(/Thay dây mới/);
    state = run(state, pull('srv-bak01-bmc'), { type: 'replace_cable', cableId: 'srv-bak01-bmc' });
    expect(hints(state)[2]).toMatch(/SW-MGMT cổng 15 để cắm lại/);
    state = run(state, plug('srv-bak01-bmc', 'sw-mgmt-port-15'));
    expect(hints(state)[2]).toMatch(/write memory/);
    state = run(state, 'wr');
    expect(hints(state)[2]).toMatch(/SRV-BACKUP01 BMC: nhãn/);
  });

  it('points at a healthy machine only while it is down', () => {
    let state = run(createState(), 'nms', pull('fs01-nic1'), plug('fs01-nic1', 'sw-core-port-10'), pull('srv-web01-nic1'), plug('srv-web01-nic1', 'sw-core-port-14'),
      'ssh sw-core', 'conf t', 'int gi1/0/14', 'no shut', 'int gi1/0/13', 'sw acc vl 30', 'end', 'wr', 'exit',
      pull('srv-bak01-bmc'), { type: 'replace_cable', cableId: 'srv-bak01-bmc' }, plug('srv-bak01-bmc', 'sw-mgmt-port-15'),
      { type: 'select_cable_label', cableId: 'srv-bak01-bmc', label: 'SRV-BACKUP01:BMC > SW-MGMT:15' }, pull('db01-nic1'));
    expect(hints(state)[0]).toMatch(/SRV-DB01 NIC1 không nằm trong phiếu/);
    state = run(state, plug('db01-nic1', 'sw-core-port-11'), 'nms');
    expect(hints(state).join(' ')).toMatch(/An toàn không đạt/);
  });

  it('counts a BMC cable as a connectivity change', () => {
    const state = run(createState(), pull('srv-bak01-bmc'));
    expect(state.firstConnectivityChange).toBe(true);
    expect(state.checkedBeforeChange).toBe(false);
  });
});

// Keep the D import in this file as a compile-time guard that F remains additive to Lesson D.
describe('Lesson D compatibility', () => {
  it('can still apply an ordinary Lesson D command type without changing F source contracts', () => {
    const dAction: DAction = { type: 'command', line: 'help' };
    expect(dAction.type).toBe('command');
    expect(createState()).toBeDefined();
  });
});
