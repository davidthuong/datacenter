import { describe, expect, it } from 'vitest';
import { createState, evaluate } from '../src/lessons/h/engine';
import { configured, installed, loggedIn, NETWORK, Run } from './lesson-h-run';

const IDS = ['os', 'data', 'network', 'mount', 'service', 'reboot', 'backup', 'media', 'safety', 'note'];
const NOTES = 'Đã cài Nebula Linux 12.4, dữ liệu backup cũ trên DATA còn nguyên.';

const failed = (run: Run) => evaluate(run.state).criteria.filter((item) => !item.passed).map((item) => item.id);
const reasons = (run: Run, id: string) => evaluate(run.state).criteria.find((item) => item.id === id)!.reasons.join('\n');
const rebooted = () => configured().run('sudo reboot').logIn();
const finished = () => rebooted().run('nebula-backup snapshots', 'sudo nebula-backup run', 'nebula-backup check').act({ type: 'eject_media' });
const close = (run: Run, notes = NOTES) => run.act({ type: 'close_ticket', notes });
const withConfig = (change: (text: string) => string) => {
  const run = configured();
  return run.save('/etc/nebula-backup/nebula-backup.yml', change(`${run.read('/etc/nebula-backup/nebula-backup.yml')}\n`)).run('sudo systemctl restart nebula-backup');
};
const withFstab = (change: (text: string) => string) => {
  const run = configured();
  return run.save('/etc/fstab', change(`${run.read('/etc/fstab')}\n`));
};

describe('Lesson H grading', () => {
  it('passes the whole lesson and gives one clear reason per criterion', () => {
    const run = finished();
    expect(failed(run)).toEqual(['note']);
    const result = evaluate(close(run).state);
    expect(result.passed).toBe(true);
    expect(result.criteria.map((item) => item.id)).toEqual(IDS);
    expect(result.criteria.every((item) => item.reasons.length === 1)).toBe(true);
  });

  it('works before anything is installed and never shows an internal id', () => {
    const result = evaluate(createState());
    expect(result.passed).toBe(false);
    expect(result.criteria.filter((item) => item.passed).map((item) => item.id)).toEqual(['data', 'media', 'safety']);
    expect(result.criteria.flatMap((item) => item.reasons).join('\n')).not.toMatch(/srv-bak01|undefined|null/);
  });

  it('wants the recorded release, running', () => {
    const old = new Run().act({ type: 'open_bmc', ip: '10.20.99.51' }, { type: 'mount_media', file: 'nebula-linux-10.9-x86_64.iso' }, { type: 'set_boot', choice: 'cdrom-once' }, { type: 'console_reboot' },
      { type: 'installer_network', network: NETWORK }, { type: 'installer_disk', disk: 'sdb' }, { type: 'installer_start' }, { type: 'console_reboot' });
    expect(reasons(old, 'os')).toBe('Máy có Nebula Linux 10.9, hồ sơ ghi 12.4.');
    const off = finished().act({ type: 'bmc_power', op: 'soft' });
    expect(failed(off)).toEqual(['os', 'mount', 'service', 'reboot', 'note']);
    expect(reasons(off, 'os')).toBe('Máy đang tắt.');
  });

  it('counts the old backups that are left', () => {
    const run = loggedIn().run('sudo mkfs.xfs -f /dev/sdb1');
    expect(failed(run)).toEqual(expect.arrayContaining(['data', 'backup', 'safety']));
    expect(reasons(run, 'data')).toMatch(/^Còn 0\/42/);
  });

  it('names every network value that differs from the records', () => {
    const run = installed({ ...NETWORK, prefix: 16, dns: '10.20.10.35', hostname: 'backup01' });
    expect(reasons(run, 'network')).toBe('Prefix đang là 16, hồ sơ ghi 24.\nDNS đang là 10.20.10.35, hồ sơ ghi 10.20.10.53.\nTên máy đang là backup01, hồ sơ ghi srv-backup01.');
  });

  it.each([
    ['a device name', (text: string) => text.replace(/UUID=3b4a\S+/, '/dev/sdb1'), /dùng \/dev\/sdb1/],
    ['noauto', (text: string) => text.replace('/srv/backup xfs defaults', '/srv/backup xfs noauto'), /noauto/],
    ['ro', (text: string) => text.replace('/srv/backup xfs defaults', '/srv/backup xfs rw,ro'), /chỉ đọc/],
    ['a wrong type', (text: string) => text.replace('/srv/backup xfs', '/srv/backup ext4'), /không gắn được: mount:.*wrong fs type/],
    ['another partition', (text: string) => text.replace(/UUID=3b4a\S+/, 'UUID=b7a4c1d9-2e6f-4a81-9c33-5d7e8f901234'), /không phải phân vùng DATA/],
    ['no line for DATA', (text: string) => text.replace(/UUID=3b4a.*\n/, ''), /chưa có dòng nào/],
    ['a lost system line', (text: string) => text.replace(/^.*\/boot\/efi.*\n/m, ''), /dòng gốc dùng được cho \/boot\/efi\./],
    ['another line that stops a later boot', (text: string) => `${text}/dev/sdb1 /mnt xfs defaults 0 0\n`, /Còn một dòng khác/],
    ['another line that stops the boot after next', (text: string) => `${text}/dev/sda1 /mnt xfs defaults 0 0\n`, /Còn một dòng khác/],
  ])('fails mount for %s in fstab', (_name, change, reason) => {
    expect(reasons(withFstab(change), 'mount')).toMatch(reason);
  });

  it.each([
    ['a label', (text: string) => text.replace(/UUID=3b4a\S+/, 'LABEL=backup')],
    ['a path by UUID', (text: string) => text.replace(/UUID=3b4a/, '/dev/disk/by-uuid/3b4a')],
    ['other spacing, options and comments', (text: string) => `# ổ backup\n${text.replace('/srv/backup xfs defaults 0 0', '/srv/backup/\txfs\tro,rw,noatime,nofail')}`],
    ['an extra harmless line', (text: string) => `${text}/dev/sdb9 /mnt xfs nofail 0 0\n`],
  ])('accepts %s', (_name, change) => {
    expect(failed(withFstab(change))).not.toContain('mount');
  });

  it('looks at what is mounted now, not only at the file', () => {
    const run = configured().run('sudo systemctl stop nebula-backup', 'sudo umount /srv/backup');
    expect(reasons(run, 'mount')).toBe('DATA chưa được gắn tại /srv/backup.');
    expect(reasons(run.run('sudo mount /dev/sda1 /srv/backup'), 'mount')).toBe('Đang gắn ở /srv/backup là một phân vùng khác, không phải DATA.');
  });

  it('says that the repository is on the system disk although its path is the recorded one', () => {
    const run = loggedIn().run('sudo dnf install -y nebula-backup', 'sudo mount /dev/sdb1 /mnt', 'sudo cp /mnt/config/nebula-backup.yml /etc/nebula-backup/', 'sudo mkdir -p /srv/backup/repo', 'sudo systemctl enable --now nebula-backup', 'sudo nebula-backup run', 'nebula-backup check');
    expect(reasons(run, 'service')).toBe('Kho đang dùng /srv/backup/repo nằm trên ổ hệ điều hành, không nằm trên DATA.');
    expect(reasons(run, 'backup')).toMatch(/chưa có bản backup mới nào[\s\S]*nằm trong kho trên ổ hệ điều hành/);
  });

  it('grades the service that runs, not the file', () => {
    expect(reasons(withConfig((text) => text.replace('02:00', '03:00')), 'service')).toBe('Lịch đang chạy là 03:00, hồ sơ ghi 02:00.');
    expect(reasons(withConfig((text) => text.replace('  - srv-web02\n', '')), 'service')).toMatch(/đang backup srv-fs01, srv-db01, srv-app02, srv-app03, srv-web01, hồ sơ ghi/);
    expect(reasons(withConfig((text) => text.replace('repo: /srv/backup/repo', 'repo: /srv/khong-co')), 'service')).toMatch(/không khởi động được: không có thư mục kho/);
    expect(failed(withConfig((text) => text.replace('  - srv-fs01\n', '').concat('  - srv-fs01\n')))).not.toContain('service');
    expect(reasons(configured().run('sudo systemctl disable nebula-backup'), 'service')).toMatch(/chưa được bật cùng máy/);
    expect(reasons(loggedIn(), 'service')).toBe('Chưa cài gói nebula-backup.');
  });

  it('gives a different reason for each missing part of the reboot', () => {
    expect(reasons(configured(), 'reboot')).toMatch(/chưa khởi động lại để thử/);
    const run = rebooted();
    expect(reasons(run, 'reboot')).toMatch(/Chưa xem lại kho/);
    expect(failed(run.run('nebula-backup status'))).not.toContain('reboot');
    expect(reasons(run.run('sudo hostnamectl set-hostname srv-backup02', 'nebula-backup status'), 'reboot')).toMatch(/chưa khởi động lại/);
    const started = loggedIn().run('sudo dnf install -y nebula-backup', 'sudo reboot').logIn();
    expect(reasons(started, 'reboot')).toMatch(/DATA không tự gắn[\s\S]*không tự chạy/);
  });

  it('wants one new backup of all six servers, read back afterwards', () => {
    const run = rebooted().run('nebula-backup check');
    expect(reasons(run, 'backup')).toBe('Kho trên DATA chưa có bản backup mới nào.');
    expect(reasons(run.run('sudo nebula-backup run'), 'backup')).toMatch(/^Chưa chạy nebula-backup check/);
    expect(failed(run.run('nebula-backup check'))).not.toContain('backup');
    expect(reasons(withConfig((text) => text.replace('  - srv-web02\n', '')).run('sudo nebula-backup run'), 'backup')).toMatch(/chỉ có 5\/6 máy/);
  });

  it('wants the virtual drive and the boot choice put back', () => {
    const run = installed();
    expect(reasons(run, 'media')).toBe('Ổ ảo vẫn gắn nebula-linux-12.4-x86_64.iso.');
    expect(reasons(run.act({ type: 'eject_media' }, { type: 'set_boot', choice: 'cdrom-always' }), 'media')).toMatch(/CD ảo luôn luôn/);
  });

  it('repeats what happened in an incident', () => {
    const run = installed().act({ type: 'bmc_power', op: 'reset' }, { type: 'open_bmc', ip: '10.20.99.42' }, { type: 'bmc_power', op: 'force' });
    expect(reasons(run, 'safety')).toMatch(/SRV-BACKUP01 bị khởi động lại cứng[\s\S]*SRV-APP02/);
  });

  it.each([
    ['Đã cài 12.4, giữ nguyên dữ liệu backup.', true],
    ['da cai nebula linux 12.4, ban backup cu con du', true],
    ['12.4 trên VD 1, không đụng VD 0', true],
    ['Bản 12.4. Mảng RAID 6 giữ nguyên', true],
    ['Đã cài 12.4 và cấu hình mạng.', false],
    ['Đã cài lại, DATA còn nguyên.', false],
    ['Cài bản 112.45, DATA còn nguyên.', false],
  ])('note "%s" is enough: %s', (notes, enough) => {
    expect(failed(close(finished(), notes)).includes('note')).toBe(!enough);
  });
});
