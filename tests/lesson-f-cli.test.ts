import { describe, expect, it } from 'vitest';
import { createState, runCommand } from '../src/lessons/f/engine';
import { formatSwitchPrompt, parseCliCommand, parseSwitchInterface } from '../src/lessons/f/cli';

describe('Lesson F IOS CLI', () => {
  it('parses interface aliases and keeps output in IOS style', () => {
    const state = createState();
    expect(parseCliCommand('  sh   int status ')).toEqual(['sh', 'int', 'status']);
    expect(parseSwitchInterface('Gi 1/0/13', 'sw-core', state.ports)).toBe('sw-core-port-13');
    expect(formatSwitchPrompt('sw-core', 'interface')).toBe('SW-CORE(config-if)# ');
  });

  it('prints initial monitoring and switch tables without revealing causes in nms', () => {
    const initial = createState();
    const nms = runCommand(initial, 'nms');
    expect(nms.ok).toBe(true);
    expect(nms.output).toContain('SRV-FS01');
    expect(nms.output).toContain('MẤT LIÊN LẠC');
    expect(nms.output).not.toMatch(/lỏng|hỏng|VLAN|shutdown|cắm nhầm/i);

    const ssh = runCommand(initial, 'ssh sw-core');
    const status = runCommand(ssh.state, 'sh int status');
    expect(status.ok).toBe(true);
    expect(status.output).toContain('Port      Name');
    expect(status.output).toContain('Gi1/0/16');
    const mac = runCommand(status.state, 'show mac address-table');
    expect(mac.output).toContain('Gi1/0/16');
  });

  it('does not turn show or bare sh in config-if into shutdown', () => {
    let state = createState();
    state = runCommand(state, 'ssh sw-core').state;
    state = runCommand(state, 'conf t').state;
    state = runCommand(state, 'int gi1/0/13').state;
    const show = runCommand(state, 'show int status');
    expect(show.ok).toBe(false);
    expect(show.state.ports['sw-core-port-13'].shutdown).toBe(false);
    const bare = runCommand(state, 'sh');
    expect(bare.ok).toBe(false);
    expect(bare.output).toContain('Ambiguous command');
    expect(bare.state.ports['sw-core-port-13'].shutdown).toBe(false);
    const shut = runCommand(state, 'shut');
    expect(shut.ok).toBe(true);
    expect(shut.state.ports['sw-core-port-13'].shutdown).toBe(true);
  });

  it('accepts unique prefixes in every switch mode and rejects exec commands without do', () => {
    let state = createState();
    state = runCommand(state, 'ssh sw-core').state;
    for (const command of ['sho int stat', 'sh interf status', 'sh vl br', 'sh mac add', 'sh runn int g1/0/14', 'sh startup', 'sh logg']) {
      const result = runCommand(state, command);
      expect(result.ok, command).toBe(true);
      state = result.state;
    }
    state = runCommand(state, 'config t').state;
    state = runCommand(state, 'inter gi1/0/13').state;
    expect(runCommand(state, 'wr').ok).toBe(false);
    expect(runCommand(state, 'do wr').ok).toBe(true);
    expect(runCommand(state, 'do sh int status').ok).toBe(true);
  });

  it('reports the modeled-port boundary, NMS count, and MAC rows on the current switch', () => {
    const laptop = createState();
    const nms = runCommand(laptop, 'nms');
    expect(nms.output).toContain('NMS · 12 địa chỉ');
    expect(nms.output).toMatch(/Mất liên lạc: 4\/12$/);
    const ssh = runCommand(laptop, 'ssh sw-core');
    const status = runCommand(ssh.state, 'show interfaces status');
    expect(status.output).toContain('Gi1/0/23');
    expect(status.output).toContain('(chỉ hiện các cổng được mô phỏng)');
    expect(status.output.split('\n').some((line) => line.startsWith('Gi1/0/1 '))).toBe(false);
    const badMacInterface = runCommand(status.state, 'show mac address-table interface gi1/0/1');
    expect(badMacInterface.ok).toBe(false);
    expect(badMacInterface.output).toContain('Gi1/0/1 không được mô phỏng');
  });
});

describe('Lesson F CLI answers the habits of a network admin', () => {
  const onSwitch = () => runCommand(createState(), 'ssh sw-core').state;
  it('puts the caret under the wrong word, above the message', () => {
    expect(runCommand(onSwitch(), 'show interfaces foo').output).toBe("show interfaces foo\n                ^\n% Invalid input detected at '^' marker.");
  });
  it('says what to use instead of a command that is not modelled', () => {
    for (const line of ['sh ip int br', 'show interfaces gi1/0/14', 'show run | include vlan']) {
      expect(runCommand(onSwitch(), line).output).toMatch(/chưa được mô phỏng. Dùng /);
    }
  });
  it('sends a ping typed on the switch back to the laptop', () => {
    expect(runCommand(onSwitch(), 'ping 10.20.30.61').output).toMatch(/về laptop rồi ping/);
    expect(runCommand(runCommand(onSwitch(), 'conf t').state, 'do ping 10.20.30.61').output).toMatch(/về laptop rồi ping/);
  });
  it('accepts enable out of habit and still refuses end outside configuration', () => {
    for (const line of ['en', 'enable']) expect(runCommand(onSwitch(), line)).toMatchObject({ ok: true, output: '', prompt: 'SW-CORE# ' });
    expect(runCommand(onSwitch(), 'end').ok).toBe(false);
  });
  it('answers a trailing question mark with help', () => {
    expect(runCommand(onSwitch(), 'show ?').output).toContain('show vlan brief');
  });
  it('keeps table headers above their columns', () => {
    const vlan = runCommand(onSwitch(), 'show vlan brief').output.split('\n');
    expect(vlan[1].indexOf('active')).toBe(vlan[0].indexOf('Status'));
    const mac = runCommand(onSwitch(), 'show mac address-table').output.split('\n');
    expect(mac[2].indexOf('DYNAMIC')).toBe(mac[1].indexOf('Type'));
    expect(mac[2].indexOf('Gi1/0')).toBe(mac[1].indexOf('Ports'));
  });
});
