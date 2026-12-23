import { describe, expect, it } from 'vitest';
import {
  apply,
  createState,
  diskInvariant,
  diskUsageGb,
  evaluate,
  hints,
  isAction,
  isClosed,
  prompt,
  readFile,
  replayActions,
  runCommand,
} from '../src/lessons/b/engine';
import type { Action, State } from '../src/lessons/b/types';

const initial = () => createState();
const command = (state: State, line: string) => runCommand(state, line).state;
const ssh = () => command(initial(), 'ssh admin@srv-web01');
const server = (lines: string[]) => lines.reduce((state, line) => command(state, line), ssh());
function assertInvariant(state: State): void {
  expect(diskInvariant(state)).toBe(true);
  expect(state.disk.usedGb).toBe(diskUsageGb(state).usedGb);
}

describe('Lesson B initial state and tokenizer', () => {
  it('starts on the helpdesk PC with a full disk and HTTP 500', () => {
    const state = initial();
    expect(prompt(state)).toBe('helpdesk@pc-hd07:~$ ');
    expect(state.disk.usedGb).toBe(50);
    expect(state.webStatus).toBe(500);
    assertInvariant(state);
  });

  it('recognizes all action shapes and rejects malformed actions', () => {
    expect(isAction({ type: 'command', line: 'df -h' })).toBe(true);
    expect(isAction({ type: 'save_file', path: '/x', content: '' })).toBe(true);
    expect(isAction({ type: 'close_ticket', cause: 'x', notes: 'y' })).toBe(true);
    expect(isAction({ type: 'command', line: 42 })).toBe(false);
    expect(isAction({ type: 'command', line: 'x', extra: true })).toBe(false);
  });

  it('accepts extra spaces, quoted arguments, and sudo at the beginning', () => {
    const state = ssh();
    expect(runCommand(state, '  sudo   ls   "/var/log/intranet-app"  ').ok).toBe(true);
    expect(runCommand(state, "cat '/etc/logrotate.d/intranet-app'").output).toContain('rotate 7');
  });

  it('rejects unmatched quotes and unsupported shell syntax', () => {
    expect(runCommand(ssh(), "cat '/var/log/intranet-app/app.log").ok).toBe(false);
    expect(runCommand(ssh(), 'df -h && du -sh /').output).toContain('chưa được mô phỏng');
    expect(runCommand(ssh(), 'cat /var/log/intranet-app/app.log > /tmp/x').ok).toBe(false);
  });

  it('supports the four documented pipe forms and rejects other pipes', () => {
    const state = ssh();
    expect(runCommand(state, 'find / -type f -size +5G | grep app').output).toContain('app.log');
    expect(runCommand(state, 'find / -type f -size +5G | head').ok).toBe(true);
    expect(runCommand(state, 'find / -type f -size +5G | tail').ok).toBe(true);
    expect(runCommand(state, 'find / -type f -size +5G | sort -h').ok).toBe(true);
    expect(runCommand(state, 'find / -type f | wc -l').ok).toBe(false);
  });
});

describe('Lesson B PC and SSH terminal', () => {
  it('answers ping, nslookup, and intranet curl on the PC', () => {
    const state = initial();
    expect(runCommand(state, 'ping intranet.nebula.lan').output).toContain('64 bytes');
    expect(runCommand(state, 'nslookup intranet.nebula.lan').output).toContain('10.20.30.21');
    expect(runCommand(state, 'curl -I http://intranet.nebula.lan').output).toContain('500');
  });

  it('opens SSH for the hostname and address and changes the prompt', () => {
    const state = ssh();
    expect(state.connection).toBe('server');
    expect(prompt(state)).toBe('admin@srv-web01:/home/admin$ ');
    expect(runCommand(initial(), 'ssh admin@unknown').ok).toBe(false);
  });

  it('supports pwd, cd, relative paths, and exit', () => {
    let state = ssh();
    expect(runCommand(state, 'pwd').output).toBe('/home/admin');
    state = command(state, 'cd /var/log/intranet-app');
    expect(prompt(state)).toBe('admin@srv-web01:/var/log/intranet-app$ ');
    expect(runCommand(state, 'ls').output).toContain('app.log');
    state = command(state, 'cd ..');
    expect(state.cwd).toBe('/var/log');
    state = command(state, 'exit');
    expect(prompt(state)).toBe('helpdesk@pc-hd07:~$ ');
  });

  it('prints file listings, content, and disk usage', () => {
    const state = ssh();
    expect(runCommand(state, 'ls -lh /var/log/intranet-app').output).toContain('37G');
    expect(runCommand(state, 'cat /etc/logrotate.d/intranet-app').output).toContain('copytruncate');
    expect(runCommand(state, 'df -h').output).toContain('100%');
    expect(runCommand(state, 'du -sh /var/log/intranet-app').output).toContain('37G');
  });

  it('supports find and lsof including deleted-open handles', () => {
    const state = server(['find / -type f -size +5G', 'sudo rm /var/log/intranet-app/app.log']);
    expect(runCommand(state, 'lsof +L1').output).toContain('(deleted)');
    expect(runCommand(state, 'find /srv -type f -size +3G').output).toContain('leave-request');
  });

  it('marks a seen file when ls, du, find, or lsof is used', () => {
    let state = ssh();
    state = command(state, 'ls /var/log/intranet-app');
    expect(state.observedPaths).toContain('/var/log/intranet-app/app.log');
    state = command(state, 'du -sh /var/log/intranet-app/app.log');
    expect(state.observedPaths).toContain('/var/log/intranet-app/app.log');
  });
});

describe('Lesson B disk recovery table', () => {
  it('rm app.log while running hides it but keeps df full and exposes deleted-open', () => {
    let state = server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log']);
    expect(state.files['/var/log/intranet-app/app.log']).toBeUndefined();
    expect(state.disk.usedGb).toBe(50);
    expect(state.deletedOpenFiles[0].path).toContain('app.log');
    expect(state.webStatus).toBe(500);
    assertInvariant(state);
  });

  it('restarting after rm releases the handle and returns HTTP 200', () => {
    const state = server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log', 'sudo systemctl restart intranet-app']);
    expect(state.deletedOpenFiles).toHaveLength(0);
    expect(state.disk.usedGb).toBeLessThan(50);
    expect(state.webStatus).toBe(200);
    expect(state.services['intranet-app']).toBe('active');
    assertInvariant(state);
  });

  it('truncate releases space immediately without restarting', () => {
    const state = server(['ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log']);
    expect(state.files['/var/log/intranet-app/app.log']?.sizeGb).toBe(0);
    expect(state.disk.usedGb).toBe(13);
    expect(state.webStatus).toBe(200);
    assertInvariant(state);
  });

  it('restart on a full disk fails when nothing was released', () => {
    const state = server(['sudo systemctl restart intranet-app']);
    expect(state.services['intranet-app']).toBe('failed');
    expect(state.webStatus).toBe(502);
    assertInvariant(state);
  });

  it('reboot closes SSH, records five minutes downtime, and fails if disk remains full', () => {
    const state = server(['sudo reboot']);
    expect(state.connection).toBe('pc');
    expect(state.rebooted).toBe(true);
    expect(state.sshDowntimeMinutes).toBe(5);
    expect(state.webStatus).toBe(502);
    assertInvariant(state);
  });

  it('deleting the log directory holds space then causes restart failure', () => {
    const state = server(['ls -la /var/log/intranet-app', 'sudo rm -rf /var/log/intranet-app', 'sudo systemctl restart intranet-app']);
    expect(state.directoryDeleted).toBe(true);
    expect(state.disk.usedGb).toBe(13);
    expect(state.services['intranet-app']).toBe('failed');
    expect(state.webStatus).toBe(502);
    assertInvariant(state);
  });

  it('recreates the log directory and restarts the app successfully', () => {
    const state = server(['sudo rm -rf /var/log/intranet-app', 'sudo systemctl restart intranet-app', 'sudo mkdir -p /var/log/intranet-app', 'sudo systemctl restart intranet-app']);
    expect(state.services['intranet-app']).toBe('active');
    expect(state.webStatus).toBe(200);
    expect(state.files['/var/log/intranet-app/app.log']).toBeDefined();
    assertInvariant(state);
  });

  it('deleting uploads frees space but marks user data loss', () => {
    const state = server(['ls -lh /srv/intranet/uploads', 'sudo rm -rf /srv/intranet/uploads']);
    expect(state.disk.usedGb).toBe(42);
    expect(state.userDataDeleted).toBe(true);
    assertInvariant(state);
  });
});

describe('Lesson B permissions and editor', () => {
  it('rejects mutating commands without sudo and preserves state', () => {
    const state = ssh();
    const result = runCommand(state, 'rm /var/log/intranet-app/app.log');
    expect(result.ok).toBe(false);
    expect(result.state).toEqual(state);
    expect(result.output).toContain('Permission denied');
  });

  it('opens nano, vi, and vim with an absolute editor path', () => {
    const state = ssh();
    expect(runCommand(state, 'sudo nano /etc/logrotate.d/intranet-app').ui).toBe('edit:/etc/logrotate.d/intranet-app');
    expect(runCommand(state, 'vi /etc/logrotate.d/intranet-app').ui).toBe('edit:/etc/logrotate.d/intranet-app');
    expect(runCommand(state, 'vim /etc/logrotate.d/intranet-app').ui).toBe('edit:/etc/logrotate.d/intranet-app');
  });

  it('allows viewing without sudo but rejects saving without sudo', () => {
    let state = ssh();
    state = runCommand(state, 'nano /etc/logrotate.d/intranet-app').state;
    const result = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: 'bad' });
    expect(result.ok).toBe(false);
    expect(readFile(state, '/etc/logrotate.d/intranet-app')).toContain('daily');
  });

  it('saves a corrected logrotate file after sudo nano', () => {
    let state = ssh();
    state = runCommand(state, 'sudo nano /etc/logrotate.d/intranet-app').state;
    const content = `/var/log/intranet-app/*.log {\n daily\n rotate 7\n compress\n copytruncate\n}`;
    const result = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content });
    expect(result.ok).toBe(true);
    expect(readFile(result.state, '/etc/logrotate.d/intranet-app')).toContain('/var/log/intranet-app/*.log');
  });
});

describe('Lesson B logrotate simulation', () => {
  it('rejects the initial wrong path during a seven-day check', () => {
    let state = ssh();
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(false);
    expect(state.lastLogrotate?.matched).toBe(false);
  });

  it('accepts the exact path with daily, rotate, compress, and copytruncate', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/app.log {\n daily\n rotate 7\n compress\n copytruncate\n}` }).state;
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(true);
    expect(state.lastLogrotate?.projectedMaxGb).toBeLessThan(45);
  });

  it('accepts a glob and maxsize at most 5G without daily', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/*.log {\n maxsize 5G\n rotate 1\n compress\n postrotate\n systemctl reload intranet-app\n endscript\n}` }).state;
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(true);
  });

  it('rejects weekly without size, invalid rotate, missing reload, and missing compress', () => {
    const cases = [
      `/var/log/intranet-app/app.log {\n weekly\n rotate 7\n compress\n copytruncate\n}`,
      `/var/log/intranet-app/app.log {\n daily\n rotate 0\n compress\n copytruncate\n}`,
      `/var/log/intranet-app/app.log {\n daily\n rotate 7\n compress\n}`,
      `/var/log/intranet-app/app.log {\n daily\n rotate 7\n copytruncate\n}`,
    ];
    for (const content of cases) {
      let state = ssh();
      state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
      state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content }).state;
      state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
      expect(state.lastLogrotate?.valid).toBe(false);
    }
  });

  it('reports a syntax error by line and leaves files unchanged for malformed config', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: '/var/log/intranet-app/app.log {\n daily' }).state;
    const before = state.files['/var/log/intranet-app/app.log']?.sizeGb;
    const result = runCommand(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(result.output).toContain('Cú pháp sai');
    expect(result.state.files['/var/log/intranet-app/app.log']?.sizeGb).toBe(before);
  });

  it('does not force copytruncate on a full disk, but works after space is freed', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/app.log {\n daily\n rotate 7\n compress\n copytruncate\n}` }).state;
    expect(runCommand(state, 'sudo logrotate -f /etc/logrotate.d/intranet-app').ok).toBe(false);
    state = command(state, 'sudo truncate -s 0 /var/log/intranet-app/app.log');
    expect(runCommand(state, 'sudo logrotate -f /etc/logrotate.d/intranet-app').ok).toBe(true);
  });
});

describe('Lesson B evaluation, replay, and hints', () => {
  it('passes service, root cause, safety, and record on the safe path', () => {
    let state = server(['ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log', 'sudo nano /etc/logrotate.d/intranet-app']);
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/app.log {\n daily\n rotate 7\n compress\n copytruncate\n}` }).state;
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'close_ticket', cause: 'Log không được xoay vòng', notes: 'Đã giải phóng log và sửa cấu hình xoay vòng.' }).state;
    const result = evaluate(state);
    expect(result.passed).toBe(true);
    expect(result.criteria.every((criterion) => criterion.passed)).toBe(true);
  });

  it('fails each criterion for its corresponding bad condition', () => {
    const initialEvaluation = evaluate(initial());
    expect(initialEvaluation.criteria.find((criterion) => criterion.id === 'service')?.passed).toBe(false);
    expect(initialEvaluation.criteria.find((criterion) => criterion.id === 'root-cause')?.passed).toBe(false);
    expect(initialEvaluation.criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(true);
    expect(initialEvaluation.criteria.find((criterion) => criterion.id === 'record')?.passed).toBe(false);
    let unsafe = server(['sudo rm -rf /srv/intranet/uploads']);
    expect(evaluate(unsafe).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
  });

  it('only closes a ticket after HTTP 200 and keeps it closed afterward', () => {
    expect(apply(initial(), { type: 'close_ticket', cause: 'Log không được xoay vòng', notes: 'x' }).ok).toBe(false);
    let state = server(['ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log']);
    state = apply(state, { type: 'close_ticket', cause: 'Ổ cứng hỏng', notes: 'x' }).state;
    expect(isClosed(state)).toBe(true);
    expect(apply(state, { type: 'command', line: 'df -h' }).ok).toBe(false);
  });

  it('replays from the middle of an SSH session deterministically', () => {
    const actions: Action[] = [
      { type: 'command', line: 'ssh admin@srv-web01' },
      { type: 'command', line: 'ls /var/log/intranet-app' },
      { type: 'command', line: 'sudo truncate -s 0 /var/log/intranet-app/app.log' },
      { type: 'command', line: 'sudo systemctl status intranet-app' },
    ];
    const replay = replayActions(actions);
    expect(replay.valid).toBe(true);
    expect(replay.state.connection).toBe('server');
    expect(replay.state.disk.usedGb).toBe(13);
    assertInvariant(replay.state);
  });

  it('returns three state-dependent hints', () => {
    expect(hints(initial())).toHaveLength(3);
    expect(hints(ssh()).some((hint) => hint.includes('df'))).toBe(true);
    const freed = server(['ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log']);
    expect(hints(freed).some((hint) => hint.includes('logrotate'))).toBe(true);
  });

  it('does not mutate input state during apply or runCommand', () => {
    const state = ssh();
    const before = structuredClone(state);
    apply(state, { type: 'command', line: 'sudo rm /var/log/intranet-app/app.log' });
    runCommand(state, 'sudo truncate -s 0 /var/log/intranet-app/app.log');
    expect(state).toEqual(before);
  });

  it('replays a rejected command as invalid and does not append it', () => {
    const replay = replayActions([{ type: 'command', line: 'sudo systemctl restart nope' }]);
    expect(replay.valid).toBe(false);
    expect(replay.state.commandHistory).toEqual([]);
  });

  it('preserves a failed restart action that releases a deleted-open file', () => {
    let state = server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log']);
    const result = runCommand(state, 'sudo systemctl restart intranet-app');
    expect(result.ok).toBe(true);
    expect(result.action).toEqual({ type: 'command', line: 'sudo systemctl restart intranet-app' });
    expect(result.state.deletedOpenFiles).toHaveLength(0);
  });

  it('reports the web status through both PC and server curl', () => {
    expect(runCommand(initial(), 'curl -I http://intranet.nebula.lan').output).toContain('500');
    expect(runCommand(ssh(), 'curl -I http://localhost').output).toContain('500');
  });

  it('supports sudo aliases for service status and does not require sudo for status', () => {
    const state = ssh();
    expect(runCommand(state, 'systemctl status intranet-app').output).toContain('active');
    expect(runCommand(state, 'sudo systemctl status nginx').output).toContain('nginx.service');
  });

  it('supports head and tail line counts', () => {
    const state = ssh();
    expect(runCommand(state, 'head -n 1 /etc/logrotate.d/intranet-app').output.split('\n')).toHaveLength(1);
    expect(runCommand(state, 'tail -n 2 /etc/logrotate.d/intranet-app').output.split('\n')).toHaveLength(2);
  });

  it('supports ls and rm globbing at the end of a path', () => {
    const state = ssh();
    expect(runCommand(state, 'ls /var/log/intranet-app/*.log').output).toContain('app.log');
    const removed = server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/*.log']);
    expect(removed.files['/var/log/intranet-app/app.log']).toBeUndefined();
  });

  it('allows lsof on an active file to satisfy the seen-before safety requirement', () => {
    const state = server(['lsof /var/log/intranet-app/app.log', 'sudo rm /var/log/intranet-app/app.log']);
    expect(state.unsafeChange).toBe(false);
  });

  it('reboots successfully after releasing a deleted-open log handle', () => {
    const state = server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log', 'sudo reboot']);
    expect(state.connection).toBe('pc');
    expect(state.services['intranet-app']).toBe('active');
    expect(state.webStatus).toBe(200);
    assertInvariant(state);
  });

  it('accepts a no-compress rotation when one retained copy keeps usage below 90%', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/app.log {\n daily\n rotate 1\n copytruncate\n}` }).state;
    state = command(state, 'sudo truncate -s 0 /var/log/intranet-app/app.log');
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(true);
  });

  it('rejects a maxsize greater than 5G', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/*.log {\n maxsize 6G\n rotate 7\n compress\n copytruncate\n}` }).state;
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(false);
  });

  it('accepts a postrotate restart in place of copytruncate', () => {
    let state = ssh();
    state = command(state, 'sudo nano /etc/logrotate.d/intranet-app');
    state = apply(state, { type: 'save_file', path: '/etc/logrotate.d/intranet-app', content: `/var/log/intranet-app/*.log {\n daily\n rotate 7\n compress\n postrotate\n systemctl restart intranet-app\n endscript\n}` }).state;
    state = command(state, 'sudo logrotate -d /etc/logrotate.d/intranet-app');
    expect(state.lastLogrotate?.valid).toBe(true);
  });

  it('fails the record criterion for a wrong root-cause selection even with notes', () => {
    let state = server(['ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log']);
    state = apply(state, { type: 'close_ticket', cause: 'Ổ cứng hỏng', notes: 'Đã xử lý.' }).state;
    expect(evaluate(state).criteria.find((criterion) => criterion.id === 'record')?.passed).toBe(false);
  });

  it('fails the safety criterion after reboot and after deleting an upload', () => {
    const rebooted = server(['sudo reboot']);
    expect(evaluate(rebooted).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
    const deleted = server(['ls /srv/intranet/uploads', 'sudo rm -rf /srv/intranet/uploads']);
    expect(evaluate(deleted).criteria.find((criterion) => criterion.id === 'safety')?.passed).toBe(false);
  });

  it('returns an absolute file content value and undefined for a missing file', () => {
    const state = initial();
    expect(readFile(state, '/etc/logrotate.d/intranet-app')).toContain('daily');
    expect(readFile(state, '/missing')).toBeUndefined();
  });

  it('expands trailing globs for du and reports every matched entry', () => {
    const state = ssh();
    const result = runCommand(state, 'du -sh /var/log/*');
    expect(result.ok).toBe(true);
    expect(result.output).toContain('37G\t/var/log/intranet-app');
    expect(result.state.observedPaths).toContain('/var/log/intranet-app/app.log');
  });

  it('renders directories as 4.0K in human-readable listings', () => {
    expect(runCommand(ssh(), 'ls -lh /var/log').output).toContain('4.0K');
  });

  it('shows the live app log holder and changes it to deleted after rm', () => {
    const before = runCommand(ssh(), 'lsof /var/log/intranet-app/app.log');
    expect(before.output).toContain('/var/log/intranet-app/app.log');
    expect(before.output).not.toContain('(deleted)');
    const after = runCommand(server(['ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log']), 'lsof /var/log/intranet-app/app.log');
    expect(after.output).toContain('(deleted)');
  });

  it('keeps journal output consistent with the service state', () => {
    const active = runCommand(ssh(), 'journalctl -u intranet-app');
    expect(active.output).not.toContain('intranet-app.service: failed');
    const failed = runCommand(ssh(), 'sudo systemctl restart intranet-app');
    expect(runCommand(failed.state, 'journalctl -u intranet-app').output).toContain('intranet-app.service: failed');
  });
});
