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
    const show = runCommand(state, 'sh int status');
    expect(show.ok).toBe(false);
    expect(show.state.ports['sw-core-port-13'].shutdown).toBe(false);
    const bare = runCommand(state, 'sh');
    expect(bare.ok).toBe(false);
    expect(bare.state.ports['sw-core-port-13'].shutdown).toBe(false);
    const shut = runCommand(state, 'shut');
    expect(shut.ok).toBe(true);
    expect(shut.state.ports['sw-core-port-13'].shutdown).toBe(true);
  });
});
