import { expect } from 'vitest';
import { apply, createState, runCommand } from '../src/lessons/h/engine';
import type { Action, NetworkConfig, State } from '../src/lessons/h/types';

export const NETWORK: NetworkConfig = { nic: 'eno1', ip: '10.20.30.51', prefix: 24, gateway: '10.20.30.1', dns: '10.20.10.53', hostname: 'srv-backup01' };
export const FSTAB_LINE = 'UUID=3b4a1f2c-7f9e-4e8d-a6d1-1b2c3d4e5f60 /srv/backup xfs defaults 0 0';

/** Plays lesson H through the public engine and remembers the last output. */
export class Run {
  state: State = createState();
  actions: Action[] = [];
  output = '';

  act(...actions: Action[]): this {
    for (const action of actions) {
      const result = apply(this.state, action);
      expect(result.ok, `${JSON.stringify(action)}: ${result.output}`).toBe(true);
      this.state = result.state;
      this.output = result.output;
      this.actions.push(action);
    }
    return this;
  }

  run(...lines: string[]): this {
    for (const line of lines) this.act({ type: 'command', line });
    return this;
  }

  /** A command that must be turned down without changing anything. */
  refuses(line: string): string {
    const before = structuredClone(this.state);
    const result = runCommand(this.state, line);
    expect(result.ok, `${line}: ${result.output}`).toBe(false);
    expect(this.state).toEqual(before);
    return result.output;
  }

  logIn(): this {
    this.run('ssh srv-backup01');
    if (this.output.includes('IDENTIFICATION HAS CHANGED')) this.run('ssh-keygen -R srv-backup01', 'ssh srv-backup01');
    return this.state.session.kind === 'hostkey' ? this.run('yes') : this;
  }

  save(path: string, content: string): this {
    return this.run(`sudo nano ${path}`).act({ type: 'save_file', via: 'ssh', path, content });
  }

  read(path: string): string {
    return this.run(`cat ${path}`).output;
  }

  /** The partition of DATA as it is called since the last boot. */
  get dataDevice(): string {
    return this.state.system!.boots % 2 ? '/dev/sdb1' : '/dev/sda1';
  }
}

export function installed(network = NETWORK): Run {
  return new Run().run('wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso').act(
    { type: 'open_bmc', ip: '10.20.99.51' },
    { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' },
    { type: 'set_boot', choice: 'cdrom-once' },
    { type: 'console_reboot' },
    { type: 'installer_network', network },
    { type: 'installer_disk', disk: 'sdb' },
    { type: 'installer_start' },
    { type: 'console_reboot' },
  );
}

export const loggedIn = () => installed().logIn();

/** DATA in fstab, package, saved configuration and the service running. */
export const configured = () => loggedIn().run(
  'sudo mkdir -p /srv/backup',
  `echo '${FSTAB_LINE}' | sudo tee -a /etc/fstab`,
  'sudo mount -a',
  'sudo dnf install -y nebula-backup',
  'sudo cp /srv/backup/config/nebula-backup.yml /etc/nebula-backup/',
  'sudo systemctl enable --now nebula-backup',
);
