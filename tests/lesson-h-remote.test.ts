import { describe, expect, it } from 'vitest';
import { installSystem } from '../src/lessons/h/system';
import { apply, consoleText, createState, isAction, reachable, replayProgress } from '../src/lessons/h/engine';
import type { Action, NetworkConfig, State } from '../src/lessons/h/types';

const network: NetworkConfig = { nic: 'eno1', ip: '10.20.30.51', prefix: 24, gateway: '10.20.30.1', dns: '10.20.10.53', hostname: 'srv-backup01' };
const step = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};

function installedState(): State {
  let state = createState();
  state = step(state, { type: 'command', line: 'wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso' });
  state = step(state, { type: 'open_bmc', ip: '10.20.99.51' });
  state = step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' });
  state = step(state, { type: 'set_boot', choice: 'cdrom-once' });
  state = step(state, { type: 'console_reboot' });
  state = step(state, { type: 'installer_network', network });
  state = step(state, { type: 'installer_disk', disk: 'sdb' });
  state = step(state, { type: 'installer_start' });
  state = step(state, { type: 'console_reboot' });
  return state;
}

describe('Lesson H remote machine', () => {
  it('starts with the expected no-boot screen and preserves input state', () => {
    const state = createState();
    const result = apply(state, { type: 'open_bmc', ip: '10.20.99.51' });
    expect(result.ok).toBe(true);
    expect(state.openBmc).toBeNull();
    expect(consoleText(state, 'srv-bak01')).toContain('No bootable device');
  });

  it('downloads the partial ISO with wget -c and then boots the installer', () => {
    let state = createState();
    state = step(state, { type: 'command', line: 'wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso' });
    expect(state.laptopFiles['nebula-linux-12.4-x86_64.iso'].sizeBytes).toBe(2_100_000_000);
    state = step(state, { type: 'open_bmc', ip: '10.20.99.51' });
    state = step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' });
    state = step(state, { type: 'set_boot', choice: 'cdrom-once' });
    state = step(state, { type: 'console_reboot' });
    expect(state.screen).toBe('installer');
    expect(state.boot).toBe('disk');
  });

  it('installs to OS, boots, and evaluates reachability from the network form', () => {
    const state = installedState();
    expect(state.system?.volume).toBe('os');
    expect(state.system?.version).toBe('12.4');
    expect(state.screen).toBe('os');
    expect(reachable(state)).toBe(true);
    expect(consoleText(state, 'srv-bak01')).toContain('Nebula Linux 12.4');
  });

  it('fails a partial install after wiping the selected volume', () => {
    let state = createState();
    state = step(state, { type: 'open_bmc', ip: '10.20.99.51' });
    state = step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' });
    state = step(state, { type: 'set_boot', choice: 'cdrom-once' });
    state = step(state, { type: 'console_reboot' });
    state = step(state, { type: 'installer_network', network });
    state = step(state, { type: 'installer_disk', disk: 'sda' });
    state = step(state, { type: 'installer_start' });
    expect(state.screen).toBe('install-failed');
    expect(state.incidents.some((item) => item.code === 'data-destroyed')).toBe(true);
    expect(state.data.filesystem).toBeNull();
  });

  it('drops SSH after the server key changes and keeps wrong-server incidents once', () => {
    let state = installedState();
    state = step(state, { type: 'command', line: 'ssh-keygen -R srv-backup01' });
    state = step(state, { type: 'command', line: 'ssh srv-backup01' });
    expect(state.session.kind).toBe('hostkey');
    state = step(state, { type: 'command', line: 'yes' });
    expect(state.session.kind).toBe('server');
    state = step(state, { type: 'command', line: 'exit' });
    state = step(state, { type: 'open_bmc', ip: '10.20.99.42' });
    state = step(state, { type: 'bmc_power', op: 'soft' });
    expect(state.incidents.filter((item) => item.code === 'wrong-server')).toHaveLength(1);
    expect(apply(state, { type: 'bmc_power', op: 'soft' }).ok).toBe(false);
  });

  it('validates every action field and replays prefixes deterministically', () => {
    expect(isAction({ type: 'set_boot', choice: 'disk', extra: true })).toBe(false);
    expect(isAction({ type: 'bmc_power', op: 'force' })).toBe(true);
    const actions: Action[] = [
      { type: 'open_bmc', ip: '10.20.99.51' },
      { type: 'set_boot', choice: 'disk' },
      { type: 'command', line: 'help' },
    ];
    let live = createState();
    for (let index = 0; index <= actions.length; index += 1) {
      expect(replayProgress({ version: 1, actions: actions.slice(0, index) }).state).toEqual(live);
      if (index < actions.length) live = step(live, actions[index]);
    }
  });

  it.each([
    ['disk', false, 'no-boot'], ['disk', true, 'os'],
    ['cdrom-once', false, 'installer'], ['cdrom-once', true, 'installer'],
    ['cdrom-always', false, 'installer'], ['cdrom-always', true, 'installer'],
  ] as const)('follows boot order %s with media=%s and OS=%s', (choice, hasSystem, expected) => {
    let state = createState();
    state.boot = choice;
    if (choice !== 'disk') state.media = 'nebula-linux-12.4-x86_64.iso';
    if (hasSystem) {
      installSystem(state, 'os', '12.4', network);
    }
    state = step(state, { type: 'console_reboot' });
    expect(state.screen).toBe(expected);
    expect(choice === 'cdrom-once' ? state.boot : true).toBe(choice === 'cdrom-once' ? 'disk' : true);
  });

  it('only records dirty-shutdown when force/reset interrupts the OS', () => {
    let state = installedState();
    state = step(state, { type: 'bmc_power', op: 'force' });
    expect(state.incidents.some((item) => item.code === 'dirty-shutdown')).toBe(true);
    state = createState();
    state = step(state, { type: 'open_bmc', ip: '10.20.99.51' });
    state = step(state, { type: 'bmc_power', op: 'reset' });
    expect(state.incidents.some((item) => item.code === 'dirty-shutdown')).toBe(false);
  });

  it('turns media loss during install into install-failed but eject after install is harmless', () => {
    let state = installedState();
    state = step(state, { type: 'eject_media' });
    expect(state.screen).toBe('os');
    state = step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' });
    state = step(state, { type: 'set_boot', choice: 'cdrom-always' });
    state = step(state, { type: 'bmc_power', op: 'soft' });
    state = step(state, { type: 'bmc_power', op: 'on' });
    state = step(state, { type: 'eject_media' });
    expect(state.screen).toBe('install-failed');
  });

  it.each([['nebula-linux-12.4-x86_64.iso', '12.4'], ['nebula-linux-10.9-x86_64.iso', '10.9']])('names the version of %s in the installer', (file, version) => {
    let state = step(createState(), { type: 'open_bmc', ip: '10.20.99.51' });
    state = step(state, { type: 'mount_media', file });
    state = step(state, { type: 'set_boot', choice: 'cdrom-once' });
    expect(consoleText(step(state, { type: 'console_reboot' }), 'srv-bak01')).toBe(`Trình cài Nebula Linux ${version}`);
  });

  it('breaks the running installer when another image takes the place of its own', () => {
    let state = step(createState(), { type: 'open_bmc', ip: '10.20.99.51' });
    state = step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' });
    state = step(state, { type: 'set_boot', choice: 'cdrom-once' });
    state = step(state, { type: 'console_reboot' });
    expect(step(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' }).screen).toBe('installer');
    state = step(state, { type: 'mount_media', file: 'nebula-linux-10.9-x86_64.iso' });
    expect([state.screen, state.installer.failure, state.media]).toEqual(['install-failed', 'media-lost', 'nebula-linux-10.9-x86_64.iso']);
  });
});
