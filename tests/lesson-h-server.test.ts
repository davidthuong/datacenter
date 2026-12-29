import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/lessons/h/backup-service';
import { apply, prompt, readFile, replayProgress } from '../src/lessons/h/engine';
import { DATA_CONFIG } from '../src/lessons/h/scenario';
import { configured, FSTAB_LINE, installed, loggedIn, NETWORK } from './lesson-h-run';

const CONFIG = '/etc/nebula-backup/nebula-backup.yml';

describe('Lesson H server shell', () => {
  it('walks through directories and shows the prompt of the current one', () => {
    const run = loggedIn();
    expect(prompt(run.state)).toBe('admin@srv-backup01:~$ ');
    run.run('cd /etc');
    expect(prompt(run.state)).toBe('admin@srv-backup01:/etc$ ');
    expect(run.run('pwd').output).toBe('/etc');
    expect(run.run('cat os-release').output).toMatch(/12\.4/);
    expect(prompt(run.run('cd').state)).toBe('admin@srv-backup01:~$ ');
    expect(run.refuses('cd /khong-co')).toMatch(/No such file/);
  });

  it('filters output through pipes', () => {
    const run = loggedIn();
    expect(run.run('lsblk -f | grep -i BACKUP').output).toMatch(/^└─sdb1/);
    expect(run.run('cat /etc/fstab | grep xfs | tail -n 1').output).toMatch(/\/boot /);
    expect(run.run('head -1 /etc/os-release').output).toBe('NAME="Nebula Linux"');
    expect(run.run('lsblk | grep -v part | head -2').output.split('\n')).toHaveLength(2);
    expect(run.refuses('lsblk | sort')).toMatch(/chưa được mô phỏng/);
  });

  it.each([
    ["sudo echo 'x' >> /etc/fstab", /Permission denied/], ["echo 'x' > /etc/fstab", /Permission denied/], ["echo 'x' | tee -a /etc/fstab", /Permission denied/],
    ['mkdir /srv/backup', /Permission denied/], ['rm /etc/fstab', /Permission denied/], ['cp /etc/fstab /etc/fstab.bak', /Permission denied/], ['reboot', /sudo/], ['systemctl restart nebula-backup', /sudo/],
    ['dnf install nebula-backup', /superuser/], ['sudo mkdir -p /srv/backup && sudo mount -a', /từng lệnh/], ['ls; pwd', /từng lệnh/], ['sudo su', /sudo trước từng lệnh/], ['sudo cd /root', /command not found/],
    ["echo 'chưa đóng", /nháy/], ['sudo rm -rf /', /file hệ thống/], ['sudo rm -rf /etc', /file hệ thống/], ["echo 'x' | sudo tee /etc/resolv.conf", /Console từ xa/], ['nebula-backup status', /command not found/],
    ['sudo systemctl enable nebula-backup', /could not be found/], ['htop', /chưa được mô phỏng/], ['toString', /chưa được mô phỏng/],
  ])('refuses "%s"', (line, reason) => {
    expect(loggedIn().refuses(line)).toMatch(reason);
  });

  it('lets admin write at home without sudo', () => {
    const run = loggedIn().run('cp /etc/fstab ~/fstab.bak', 'mkdir ghi-chu', 'mv fstab.bak ghi-chu/', 'ls ghi-chu');
    expect(run.output).toBe('fstab.bak');
    expect(run.run('rm -r ghi-chu', 'ls').output).toBe('');
  });

  it('adds with tee -a and overwrites with tee', () => {
    const run = loggedIn().run("echo 'mot' | sudo tee /etc/thu", "echo 'hai | ba' | sudo tee -a /etc/thu");
    expect(run.read('/etc/thu')).toBe('mot\nhai | ba');
    expect(run.run("echo 'bon' | sudo tee /etc/thu", 'cat /etc/thu').output).toBe('bon');
  });

  it('saves only what sudo nano opened in this session', () => {
    const run = loggedIn();
    const before = readFile(run.state, 'ssh', '/etc/fstab')!;
    const save = () => apply(run.state, { type: 'save_file', via: 'ssh', path: '/etc/fstab', content: 'x' });
    expect(save().ok).toBe(false);
    run.run('nano /etc/fstab');
    expect(save().ok).toBe(false);
    run.run('sudo nano /etc/fstab');
    expect(save().ok).toBe(true);
    run.run('exit').logIn();
    expect(save().ok).toBe(false);
    expect(readFile(run.state, 'ssh', '/etc/fstab')).toBe(before);
  });

  it('nano creates a file on saving, not on opening', () => {
    const run = loggedIn().run('sudo nano /etc/moi');
    expect(run.refuses('cat /etc/moi')).toMatch(/No such file/);
    run.act({ type: 'save_file', via: 'ssh', path: '/etc/moi', content: 'a\n' });
    expect(run.read('/etc/moi')).toBe('a');
    expect(run.refuses('sudo nano /khong/co')).toMatch(/No such file/);
  });

  it('renames the machine everywhere', () => {
    const run = loggedIn().run('sudo hostnamectl set-hostname may-moi');
    expect(prompt(run.state)).toMatch(/^admin@may-moi/);
    expect(run.read('/etc/hostname')).toBe('may-moi');
    expect(run.refuses('sudo hostnamectl set-hostname may_moi')).toMatch(/Invalid/);
  });

  it('answers network questions from the installed configuration', () => {
    const run = loggedIn();
    expect(run.run('ip a').output).toMatch(/eno1[\s\S]*10\.20\.30\.51\/24[\s\S]*eno2[\s\S]*DOWN/);
    expect(run.run('ip r').output).toBe('default via 10.20.30.1 dev eno1\n10.20.30.0/24 dev eno1 scope link src 10.20.30.51');
    expect(run.run('ping srv-fs01').output).toMatch(/3 received/);
    expect(run.run('ping 10.20.30.99').output).toMatch(/100% packet loss/);
    const wrongDns = installed({ ...NETWORK, dns: '1.1.1.1' }).logIn();
    expect(wrongDns.run('ping mirror.nebula.lan').output).toMatch(/name resolution/);
    expect(wrongDns.run('sudo dnf install -y nebula-backup').output).toMatch(/resolve host/);
  });

  it('reboot and poweroff end the session', () => {
    expect(loggedIn().run('sudo shutdown -r now').state).toMatchObject({ screen: 'os', session: { kind: 'laptop' } });
    expect(loggedIn().run('sudo poweroff').state).toMatchObject({ screen: 'off', session: { kind: 'laptop' }, incidents: [] });
  });
});

describe('Lesson H backup service', () => {
  it('runs on DATA and shows the old backups', () => {
    const run = configured().run('nebula-backup status');
    expect(run.output).toMatch(/\/srv\/backup\/repo \(nằm trên \/dev\/sdb1\)[\s\S]*42, mới nhất 2026-12-27 02:00/);
    run.run('nebula-backup snapshots');
    expect(run.output.split('\n')[0]).toBe('2026-11-16 02:00  6 máy');
    expect(run.output).toMatch(/2026-11-30 02:00[^\n]*\n2026-12-01 02:00/);
    expect(run.output).toMatch(/Tổng cộng 42/);
    run.run('sudo nebula-backup run', 'nebula-backup check');
    expect(run.output).toMatch(/43/);
    expect(run.state.data.repositories['/repo']).toMatchObject({ newSnapshots: [{ clients: 6 }], checkedAt: 43 });
  });

  it('starts with an empty repository and no machine before it is configured', () => {
    const run = loggedIn().run('sudo dnf install nebula-backup', 'sudo systemctl enable --now nebula-backup.service', 'nebula-backup snapshots');
    expect(run.output).toMatch(/Tổng cộng 0/);
    expect(run.run('sudo nebula-backup run').output).toMatch(/không có gì để backup/);
  });

  it('a second dnf install leaves the configuration and the service alone', () => {
    const run = configured().run('sudo dnf install -y nebula-backup');
    expect(run.output).toMatch(/already installed/);
    expect(run.state.system!.service).toMatchObject({ enabled: true, status: 'active' });
    expect(run.read(CONFIG)).toBe(DATA_CONFIG.trimEnd());
  });

  it('keeps the repository it opened until a restart, even when DATA is mounted over it', () => {
    const run = loggedIn().run('sudo dnf install -y nebula-backup', 'sudo mkdir -p /srv/backup/repo').save(CONFIG, DATA_CONFIG).run('sudo systemctl start nebula-backup', 'sudo nebula-backup run', 'nebula-backup status');
    expect(run.output).toMatch(/nằm trên \/dev\/sda3[\s\S]*Bản backup: 1,/);
    run.run(`echo '${FSTAB_LINE}' | sudo tee -a /etc/fstab`, 'sudo mount -a', 'nebula-backup status');
    expect(run.output).toMatch(/nằm trên \/dev\/sda3/);
    run.run('sudo systemctl restart nebula-backup', 'nebula-backup status');
    expect(run.output).toMatch(/nằm trên \/dev\/sdb1[\s\S]*42/);
  });

  it('fails with a reason in the journal', () => {
    const run = loggedIn().run('sudo dnf install -y nebula-backup').save(CONFIG, DATA_CONFIG).run('sudo systemctl start nebula-backup');
    expect(run.output).toMatch(/Job for nebula-backup\.service failed/);
    expect(run.run('systemctl is-active nebula-backup').output).toBe('failed');
    expect(run.run('journalctl -u nebula-backup').output).toMatch(/không có thư mục kho \/srv\/backup\/repo/);
    expect(run.run('nebula-backup status').output).toMatch(/Dịch vụ không chạy/);
  });

  it('does not take a directory with other files for a repository', () => {
    const run = loggedIn().run('sudo dnf install -y nebula-backup').save(CONFIG, DATA_CONFIG.replace('/srv/backup/repo', '/etc')).run('sudo systemctl start nebula-backup');
    expect(run.state.system!.service).toMatchObject({ status: 'failed', failure: '/etc không phải kho backup và cũng không phải thư mục rỗng' });
  });

  it('backs up only machines that exist and are switched on', () => {
    const run = configured().save(CONFIG, DATA_CONFIG.replace('srv-fs01', 'srv-fs99')).run('sudo systemctl restart nebula-backup', 'sudo nebula-backup run');
    expect(run.output).toMatch(/srv-fs99\s+LỖI/);
    expect(run.state.data.repositories['/repo'].newSnapshots[0].clients).toBe(5);
    run.act({ type: 'open_bmc', ip: '10.20.99.61' }, { type: 'bmc_power', op: 'force' }).run('sudo nebula-backup run');
    expect(run.output).toMatch(/srv-web01\s+LỖI/);
  });

  it('comes back after a reboot only when enabled', () => {
    expect(configured().run('sudo reboot').state.system!.lastBoot).toEqual({ dataAtBackupPath: true, serviceActive: true });
    expect(configured().run('sudo systemctl disable nebula-backup', 'sudo reboot').state.system!.lastBoot).toEqual({ dataAtBackupPath: true, serviceActive: false });
  });

  it('asks for another reboot after real changes only', () => {
    const run = configured().run('sudo reboot').logIn().run('nebula-backup status');
    const system = () => run.state.system!;
    const fstab = readFile(run.state, 'ssh', '/etc/fstab')!;
    run.save('/etc/fstab', fstab).run('sudo cp /srv/backup/config/nebula-backup.yml /etc/nebula-backup/', 'sudo systemctl restart nebula-backup', 'sudo systemctl enable nebula-backup', 'sudo nebula-backup run', 'sudo mount -a');
    expect(system()).toMatchObject({ configChangedSinceBoot: false, checkedSinceBoot: true });
    for (const change of ['sudo systemctl disable nebula-backup', "echo '# x' | sudo tee -a /etc/fstab", `echo '# x' | sudo tee -a ${CONFIG}`, 'sudo hostnamectl set-hostname khac', `sudo rm ${CONFIG}`]) {
      expect(apply(run.state, { type: 'command', line: change }).state.system, change).toMatchObject({ configChangedSinceBoot: true, checkedSinceBoot: false });
    }
  });

  it.each([
    ['repo: /a\nschedule: 02:00\nclients: [x, "y"]', { repo: '/a', schedule: '02:00', clients: ['x', 'y'] }],
    ["# đầu\nrepo: '/a/'\nclients:\n- x # máy x\n- y\nschedule: \"23:59\"", { repo: '/a', schedule: '23:59', clients: ['x', 'y'] }],
    ['repo /a\nschedule: "02:00"\nclients: []', { error: 'dòng 1 sai cú pháp: repo /a' }],
    ['repo: /a\nschedule: "25:00"\nclients: []', { error: 'thiếu mục schedule, hoặc giờ không ở dạng HH:MM' }],
    ['repo: a\nschedule: "02:00"\nclients: []', { error: 'thiếu mục repo, hoặc repo không phải đường dẫn đầy đủ' }],
    ['repo: /a\nschedule: "02:00"', { error: 'thiếu mục clients' }],
    ['repo: /a\n  - x\nschedule: "02:00"\nclients:', { error: 'dòng 2 sai cú pháp: - x' }],
    ['kho: /a', { error: 'dòng 1: không có mục kho' }],
  ])('reads configuration %#', (text, expected) => {
    expect(parseConfig(text)).toEqual(expected);
  });

  it('replays every step to the same state', () => {
    const run = configured().run('sudo reboot').logIn().run('nebula-backup snapshots');
    const saved = JSON.parse(JSON.stringify({ version: 1, actions: run.actions }));
    expect(replayProgress(saved)).toEqual({ state: run.state, valid: true });
  });
});
