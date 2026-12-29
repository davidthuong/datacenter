import { describe, expect, it } from 'vitest';
import { apply, createState, isoFiles, runCommand } from '../src/lessons/h/engine';

const command = (state: ReturnType<typeof createState>, line: string) => {
  const result = runCommand(state, line);
  expect(result.ok, result.output).toBe(true);
  return result;
};

describe('Lesson H laptop terminal', () => {
  it('renders help, ls and checksum output with the initial partial ISO', () => {
    const state = createState();
    expect(command(state, 'help').output).toContain('sha256sum -c SHA256SUMS');
    expect(command(state, 'ls -l').output).toContain('nebula-linux-12.4-x86_64.iso');
    expect(command(state, 'cat SHA256SUMS').output).toContain('nebula-linux-10.9-x86_64.iso');
    expect(command(state, 'sha256sum -c SHA256SUMS').output).toContain('FAILED');
  });

  it('supports wget resume, curl overwrite, and the complete-file no-op', () => {
    let state = createState();
    let result = command(state, 'wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso');
    expect(result.output).toContain('Partial Content');
    state = result.state;
    expect(state.laptopFiles['nebula-linux-12.4-x86_64.iso'].sizeBytes).toBe(2_100_000_000);
    expect(command(state, 'wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso').output).toContain('nothing to do');
    result = command(state, 'curl -O http://mirror.nebula.lan/iso/nebula-linux-10.9-x86_64.iso');
    expect(result.output).toContain('nebula-linux-10.9-x86_64.iso');
    expect(command(result.state, 'wget http://mirror.nebula.lan/iso/nebula-linux-10.9-x86_64.iso').output).toContain('.1');
  });

  it('rejects mirror 404s without saving a file', () => {
    const state = createState();
    const before = Object.keys(state.laptopFiles);
    const result = runCommand(state, 'wget -c http://mirror.nebula.lan/iso/missing.iso');
    expect(result.ok).toBe(false);
    expect(Object.keys(state.laptopFiles)).toEqual(before);
  });

  it('implements known_hosts lookup/removal by either name', () => {
    let state = createState();
    expect(command(state, 'ssh-keygen -F srv-backup01').output).toContain('srv-backup01,10.20.30.51');
    state = command(state, 'ssh-keygen -R 10.20.30.51').state;
    expect(command(state, 'ssh-keygen -F srv-backup01').output).toBe('');
    expect(command(state, 'cat ~/.ssh/known_hosts').output).not.toContain('10.20.30.51');
    expect(command(state, 'cat ~/.ssh/known_hosts').output).toContain('srv-db01');
  });

  it('downloads by every route the way the real tools do', () => {
    const url = 'http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso';
    const iso = 'nebula-linux-12.4-x86_64.iso';
    for (const [line, file] of [[`curl -O ${url}`, iso], [`curl -fLO "${url}"`, iso], [`wget -c ${url}`, iso], [`wget ${url} -O '${iso}'`, iso], [`wget ${url}`, `${iso}.1`]]) {
      const { state } = command(createState(), line);
      expect(state.laptopFiles[file].content, line).toBe('linux-12.4');
      expect(isoFiles(state), line).toContain(file);
    }
    const checked = command(command(createState(), `curl -O ${url}`).state, 'sha256sum -c SHA256SUMS').output;
    expect(checked).toBe('nebula-linux-10.9-x86_64.iso: OK\nnebula-linux-12.4-x86_64.iso: OK');
  });

  it('pings what is really there and refuses servers the lesson does not need', () => {
    const state = createState();
    expect(command(state, 'ping 10.20.99.51').output).toContain('3 received');
    expect(command(state, 'ping srv-db01').output).toContain('3 received');
    expect(command(state, 'ping 10.20.30.51').output).toContain('0 received');
    expect(runCommand(state, 'ssh srv-web01').ok).toBe(false);
    expect(command(state, 'ssh 10.20.30.51').output).toContain('Connection timed out');
    expect(runCommand(state, 'ssh -o StrictHostKeyChecking=no srv-backup01').ok).toBe(false);
    expect(runCommand(state, 'ssh admin@srv-backup01@srv-web01').ok).toBe(false);
  });

  it('ejects the image when its file is removed or renamed', () => {
    for (const line of ['rm nebula-linux-12.4-x86_64.iso', 'mv nebula-linux-12.4-x86_64.iso moi.iso']) {
      let state = apply(createState(), { type: 'open_bmc', ip: '10.20.99.51' }).state;
      state = apply(state, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' }).state;
      expect(command(state, line).state.media).toBeNull();
    }
  });

  it('uses the typed hostname for first-contact recording', () => {
    let state = createState();
    state = command(state, 'wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso').state;
    expect(runCommand(state, 'ssh srv-backup01').ok).toBe(true);
    expect(command(state, 'ssh-keygen -R srv-backup01').ok).toBe(true);
  });
});
