import { describe, expect, it } from 'vitest';
import { createState, runCommand } from '../src/lessons/g/engine';
import { parseTerminalCommand, terminalHelp } from '../src/lessons/g/cli';

const command = (state: ReturnType<typeof createState>, line: string) => {
  const result = runCommand(state, line);
  expect(result.ok, result.output).toBe(true);
  return result;
};

describe('Lesson G laptop terminal', () => {
  it('parses supported terminal commands and aliases', () => {
    expect(parseTerminalCommand('?')).toEqual({ type: 'help' });
    expect(parseTerminalCommand('pdu A')).toEqual({ type: 'pdu', pdu: 'a' });
    expect(parseTerminalCommand('ipmi backup01 power soft')).toEqual({ type: 'ipmi', machine: 'backup01', operation: 'soft' });
    expect(parseTerminalCommand('ssh admin@10.20.30.51')).toEqual({ type: 'ssh', target: 'admin@10.20.30.51' });
  });

  it('renders the required initial commands without internal identifiers', () => {
    const state = createState();
    expect(command(state, 'help').output).toContain('pdu <a|b>');
    expect(command(state, 'nms').output).toContain('12 địa chỉ');
    expect(command(state, 'pdu a').output).toContain('10,8 A');
    expect(command(state, 'pdu b').output).toContain('6,6 A');
    expect(command(state, 'ipmi web02').output).toContain('PSU2: không có điện vào');
    expect(command(state, 'ipmi db01').output).toContain('không có BMC');
    expect(command(state, 'help').output).not.toMatch(/srv-web02-psu2|undefined|power-lost/);
    expect(terminalHelp()).toContain('nms');
    expect(terminalHelp()).toContain('ipmi <máy> power <status|on|soft> — xem hoặc điều khiển nguồn');
  });

  it('lists every SSH command with a description and uses it inside a session', () => {
    let state = createState();
    state = command(state, 'ssh backup01').state;
    const output = command(state, 'help').output;
    expect(output).toContain('hostname — xem tên máy');
    expect(output).toContain('sudo shutdown -h now — tắt máy an toàn');
    expect(output).toContain('sudo poweroff — tắt máy an toàn');
    expect(output).toContain('exit — về laptop');
  });

  it('supports ssh by host name, alias, IP and soft shutdown', () => {
    let state = createState();
    state = command(state, 'ssh backup01').state;
    expect(command(state, 'hostname').output).toContain('srv-backup01');
    state = command(state, 'sudo shutdown -h now').state;
    expect(state.devices['srv-bak01'].powered).toBe(false);
    expect(command(state, 'exit').prompt).toContain('laptop-hd07');
    expect(runCommand(state, 'ssh 10.20.30.51').ok).toBe(true);
    expect(runCommand(state, 'ssh 10.20.30.51').output).toContain('không trả lời SSH');
  });

  it('returns syntax errors for bad machine and command names', () => {
    const state = createState();
    expect(runCommand(state, 'ipmi no-such').ok).toBe(false);
    expect(runCommand(state, 'ssh').ok).toBe(false);
    expect(runCommand(state, 'pdu c').ok).toBe(false);
  });
});
