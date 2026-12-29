import { describe, expect, it } from 'vitest';
import { apply, createState, isAction, replayProgress, runCommand } from '../src/lessons/i/engine';

describe('lesson I commands', () => {
  it('prints the exact laptop help', () => {
    const output = runCommand(createState(), 'help').output;
    expect(output).toContain('Lệnh trên laptop:');
    expect(output).toContain('  lb drain <máy>            rút máy khỏi cụm, chờ hết phiên');
    expect(output).toContain('lb là công cụ hư cấu; ngoài đời là HAProxy, NGINX, F5…');
  });

  it('prints exact lb status columns', () => {
    expect(runCommand(createState(), 'lb status').output).toBe([
      'CỤM web-noi-bo',
      'MÁY         TRẠNG THÁI  PHIÊN  KIỂM TRA',
      'srv-app05   ACTIVE         42  OK',
      'srv-app06   ACTIVE         48  OK',
    ].join('\n'));
  });

  it('accepts names case-insensitively for ssh', () => {
    const result = runCommand(createState(), 'ssh SRV-APP05');
    expect(result.ok).toBe(true);
    expect(result.state.shell).toBe('app05');
  });

  it('rejects BMC addresses over ssh', () => {
    expect(runCommand(createState(), 'ssh 10.20.40.65').output).toBe('ssh: connect to host 10.20.40.65 port 22: Connection refused');
  });

  it('prints ping with the requested packet count', () => {
    const output = runCommand(createState(), 'ping -c 2 srv-app05').output;
    expect(output).toContain('2 packets transmitted, 2 received, 0% packet loss, time 1002ms');
    expect(output.match(/icmp_seq=/g)?.length).toBe(2);
  });

  it('keeps ping as an ok read when the server is off', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    const stopped = apply(state, { type: 'press_power', server: 'app05' });
    const ping = runCommand(stopped.state, 'ping srv-app05');
    expect(ping.ok).toBe(true);
    expect(ping.output).toContain('100% packet loss');
  });

  it('prints uptime at the starting clock', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    expect(runCommand(state, 'uptime').output).toBe(' 09:00:00 up  5:43,  1 user,  load average: 0.42, 0.38, 0.35');
  });

  it('prints free -h for 224 GB exactly', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    expect(runCommand(state, 'free -h').output).toBe([
      '               total        used        free      shared  buff/cache   available',
      'Mem:           220Gi        30Gi       149Gi       1.1Gi        41Gi       188Gi',
      'Swap:          8.0Gi          0B       8.0Gi',
    ].join('\n'));
  });

  it('prints free -h mappings for 240 and 256 GB', () => {
    const state240 = createState();
    state240.servers.app05.memory.totalGb = 240;
    const shell240 = runCommand(state240, 'ssh srv-app05').state;
    expect(runCommand(shell240, 'free -h').output).toContain('Mem:           235Gi');
    const state256 = createState();
    state256.servers.app05.memory.totalGb = 256;
    const shell256 = runCommand(state256, 'ssh srv-app05').state;
    expect(runCommand(shell256, 'free -h').output).toContain('Mem:           251Gi');
  });

  it('prints dmidecode with empty black slots', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    const output = runCommand(state, 'sudo dmidecode -t memory').output;
    expect(output).toContain('Handle 0x1100, DMI type 17, 92 bytes');
    expect(output).toContain('Locator: A5');
    expect(output).toContain('Size: No Module Installed');
  });

  it('filters dmidecode with quoted and escaped alternatives', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    const quoted = runCommand(state, 'sudo dmidecode -t memory | grep -i -E "Locator|Part Number"');
    const escaped = runCommand(state, 'sudo dmidecode -t memory | grep -i -E Locator\\|Size');
    expect(quoted.ok).toBe(true);
    expect(quoted.output).toContain('Locator: A1');
    expect(escaped.output).toContain('Size: 32 GB');
  });

  it('returns the exact missing sudo messages', () => {
    const state = runCommand(createState(), 'ssh srv-app05').state;
    expect(runCommand(state, 'dmidecode -t memory').output).toContain('Permission denied');
    expect(runCommand(state, 'shutdown -h now').output).toContain('Interactive authentication required');
  });

  it('sets action only on successful commands', () => {
    const good = runCommand(createState(), 'lb status');
    const bad = runCommand(createState(), 'lb drain unknown');
    expect(good.action).toEqual({ type: 'command', line: 'lb status' });
    expect(bad.action).toBeUndefined();
  });

  it('makes apply(command) and runCommand agree', () => {
    const state = createState();
    const a = apply(state, { type: 'command', line: 'lb drain srv-app05' });
    const b = runCommand(state, 'lb drain srv-app05');
    expect(a.ok).toBe(b.ok);
    expect(a.output).toBe(b.output);
    expect(a.state).toEqual(b.state);
  });

  it('validates exact action shapes and bounded text', () => {
    expect(isAction({ type: 'wait', minutes: 1 })).toBe(true);
    expect(isAction({ type: 'wait', minutes: 61 })).toBe(false);
    expect(isAction({ type: 'wait', minutes: 1.5 })).toBe(false);
    expect(isAction({ type: 'set_strap', on: true, extra: 1 })).toBe(false);
    expect(isAction({ type: 'close_ticket', note: '' })).toBe(true);
    expect(isAction({ type: 'command', line: 'x'.repeat(2001) })).toBe(false);
    expect(isAction(null)).toBe(false);
  });

  it('replays a complete command list to the same state', () => {
    const actions = [
      { type: 'command', line: 'lb drain srv-app05' } as const,
      { type: 'command', line: 'wait 5' } as const,
      { type: 'command', line: 'lb enable srv-app05' } as const,
    ];
    let state = createState();
    for (const action of actions) state = apply(state, action).state;
    const replay = replayProgress({ version: 1, actions });
    expect(replay.valid).toBe(true);
    expect(replay.state).toEqual(state);
  });
});
