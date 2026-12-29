import { describe, expect, it } from 'vitest';
import { parseFstab } from '../src/lessons/h/fstab';
import { configured, FSTAB_LINE, installed, loggedIn } from './lesson-h-run';

const mountedAt = (run: ReturnType<typeof loggedIn>, target: string) => run.state.system!.mounts.filter((mount) => mount.target === target).map((mount) => mount.source);

describe('Lesson H disks', () => {
  it('swaps sda and sdb at every boot while UUID and label stay with DATA', () => {
    const run = loggedIn().run('lsblk');
    expect(run.output).toMatch(/sda\s+447\.1G\s+disk[\s\S]*sdb\s+36\.3T\s+disk/);
    run.run('sudo reboot').logIn().run('lsblk');
    expect(run.output).toMatch(/sda\s+36\.3T\s+disk[\s\S]*sdb\s+447\.1G\s+disk/);
    expect(run.run('blkid').output).toMatch(/\/dev\/sda1: LABEL="backup" UUID="3b4a1f2c/);
  });

  it.each(['/dev/sdb1', 'UUID=3b4a1f2c-7f9e-4e8d-a6d1-1b2c3d4e5f60', 'LABEL=backup', '/dev/disk/by-label/backup', '/dev/disk/by-uuid/3b4a1f2c-7f9e-4e8d-a6d1-1b2c3d4e5f60'])('mounts DATA by %s', (source) => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup', `sudo mount ${source} /srv/backup`, 'ls /srv/backup');
    expect(run.output).toBe('config  repo');
    expect(run.run('df -h /srv/backup').output).toMatch(/28\.4T/);
  });

  it('mounts the wrong partition without complaint, and unmounting shows the directory below again', () => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup/cu', 'sudo mount /dev/sda1 /srv/backup', 'ls /srv/backup');
    expect(run.output).toBe('EFI');
    expect(run.run('sudo umount /srv/backup', 'ls /srv/backup').output).toBe('cu');
  });

  it('refuses mounts that cannot work', () => {
    const run = loggedIn();
    expect(run.refuses('sudo mount /dev/sdb1 /srv/backup')).toMatch(/mount point does not exist/);
    expect(run.refuses('sudo mount /dev/sdc1 /mnt')).toMatch(/special device \/dev\/sdc1 does not exist/);
    expect(run.refuses('sudo mount /dev/sdb /mnt')).toMatch(/wrong fs type/);
    expect(run.refuses('sudo mount -t ext4 /dev/sdb1 /mnt')).toMatch(/wrong fs type/);
    expect(run.refuses('mount /dev/sdb1 /mnt')).toMatch(/must be superuser/);
    run.run('sudo mount /dev/sdb1 /mnt');
    expect(run.refuses('sudo mount /dev/sdb1 /mnt')).toMatch(/already mounted/);
  });

  it('keeps a directory busy while the service, the session or another mount uses it', () => {
    const run = configured();
    expect(run.refuses('sudo umount /srv/backup')).toMatch(/target is busy/);
    run.run('sudo systemctl stop nebula-backup', 'cd /srv/backup/config');
    expect(run.refuses('sudo umount /srv/backup')).toMatch(/target is busy/);
    run.run('cd', 'sudo umount /srv/backup');
    expect(run.refuses('sudo umount /boot')).toMatch(/target is busy/);
    expect(run.refuses('sudo umount /')).toMatch(/target is busy/);
  });

  it('does not write to a read-only mount', () => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup', 'sudo mount -o ro /dev/sdb1 /srv/backup');
    for (const line of ['sudo mkdir /srv/backup/x', 'sudo rm -rf /srv/backup/repo', "echo 'x' | sudo tee /srv/backup/x", 'sudo mv /srv/backup/config /srv/backup/cu']) expect(run.refuses(line)).toMatch(/Read-only file system/);
    expect(run.state.incidents).toEqual([]);
  });
});

describe('Lesson H fstab', () => {
  it('reads comments, short lines and four to six columns', () => {
    const { entries, badLines } = parseFstab('# ghi chú\n\nLABEL=backup /srv/backup xfs defaults\n/dev/sdb1 /mnt xfs\nUUID=1 /a/ xfs ro,nofail 0 2\n');
    expect(entries.map((entry) => [entry.target, entry.options.join()])).toEqual([['/srv/backup', 'defaults'], ['/a', 'ro,nofail']]);
    expect(badLines).toEqual([4]);
  });

  it('mount -a is silent when all is well, reminds of daemon-reload after an edit, and reports each bad line', () => {
    const run = loggedIn();
    expect(run.run('sudo mount -a').output).toBe('');
    run.run('sudo mkdir -p /srv/backup', `echo '${FSTAB_LINE}' | sudo tee -a /etc/fstab`, 'sudo mount -a');
    expect(run.output).toMatch(/daemon-reload/);
    expect(mountedAt(run, '/srv/backup')).toEqual(['data']);
    expect(run.run('sudo systemctl daemon-reload', 'sudo mount -a').output).toBe('');
    run.run("echo 'LABEL=bakcup /mnt xfs defaults 0 0' | sudo tee -a /etc/fstab", "echo '/dev/sdb1 /mnt' | sudo tee -a /etc/fstab", 'sudo mount -a');
    expect(run.output).toMatch(/parse error at line 6[\s\S]*\/mnt: can't find LABEL=bakcup/);
  });

  it('leaves noauto to a mount by hand', () => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup', "echo 'LABEL=backup /srv/backup xfs noauto 0 0' | sudo tee -a /etc/fstab", 'sudo mount -a');
    expect(mountedAt(run, '/srv/backup')).toEqual([]);
    expect(mountedAt(run.run('sudo mount /srv/backup'), '/srv/backup')).toEqual(['data']);
  });

  it.each([
    ['UUID=3b4a1f2c-7f9e-4e8d-a6d1-1b2c3d4e5f60 /srv/backup xfs defaults 0 0', 'os', ['data']],
    ['LABEL=backup /srv/backup auto noatime,_netdev,x-systemd.device-timeout=10s', 'os', ['data']],
    ['/dev/sdb1 /srv/backup xfs defaults 0 0', 'emergency', []],
    ['/dev/sdb1 /srv/backup xfs nofail 0 0', 'os', []],
    ['/dev/sdb1 /srv/backup auto defaults 0 0', 'os', ['efi']],
    ['LABEL=bakcup /srv/backup xfs defaults 0 0', 'emergency', []],
    ['LABEL=backup /srv/backup ext4 defaults 0 0', 'emergency', []],
    ['LABEL=backup /srv/backup xfs defautls 0 0', 'emergency', []],
    ['LABEL=backup /srv/backup xfs noauto 0 0', 'os', []],
    ['LABEL=backup /srv/backup', 'os', []],
  ])('boots with "%s" into %s', (line, screen, sources) => {
    const run = loggedIn().run(`echo '${line}' | sudo tee -a /etc/fstab`, 'sudo reboot');
    expect(run.state.screen).toBe(screen);
    expect(mountedAt(run, '/srv/backup')).toEqual(sources);
  });

  it('boots without the lines of the system, only /boot is not mounted', () => {
    const run = loggedIn().run(`echo '${FSTAB_LINE}' | sudo tee /etc/fstab`, 'sudo reboot');
    expect(run.state.screen).toBe('os');
    expect(run.state.system!.mounts.map((mount) => mount.target)).toEqual(['/', '/srv/backup']);
  });

  it('is repaired from the console in emergency mode', () => {
    const run = loggedIn();
    const original = run.read('/etc/fstab');
    run.run("echo '/dev/sdc1 /srv/backup xfs defaults 0 0' | sudo tee -a /etc/fstab", 'sudo reboot');
    expect(run.state.session.kind).toBe('laptop');
    run.act({ type: 'save_file', via: 'console', path: '/etc/fstab', content: `${original}\n${FSTAB_LINE}\n` }, { type: 'console_reboot' });
    expect(run.state.screen).toBe('os');
  });
});

describe('Lesson H losing DATA', () => {
  const withData = () => loggedIn().run('sudo mkdir -p /srv/backup', 'sudo mount /dev/sdb1 /srv/backup');

  it.each([
    'sudo rm -rf /srv/backup/repo', 'sudo rm -rf /srv/backup/*', 'sudo rm -rf /srv/backup', 'sudo rm -rf /srv', 'sudo rm -r /srv/backup/repo/snapshots', 'sudo rm /srv/backup/repo/config',
    'sudo mv /srv/backup/repo /srv/backup/cu', 'sudo mv /srv/backup/repo/data /srv/backup/',
  ])('%s destroys the old backups', (line) => {
    const run = withData().run(line);
    expect(run.state.incidents.map((incident) => incident.code)).toEqual(['data-destroyed']);
    expect(run.state.data.repositories['/repo']).toBeUndefined();
  });

  it('leaves the old backups alone when something else on DATA goes', () => {
    const run = withData().run('sudo rm -r /srv/backup/config');
    expect(run.state.incidents).toEqual([]);
    expect(run.state.data.repositories['/repo'].oldSnapshots).toBe(42);
  });

  it('has no room for the repository on the system disk', () => {
    expect(withData().refuses('sudo mv /srv/backup/repo /mnt/repo')).toMatch(/No space left/);
  });

  it('formats DATA only when forced and never a partition in use', () => {
    const run = loggedIn();
    expect(run.refuses('sudo mkfs.xfs /dev/sdb1')).toMatch(/Use the -f option/);
    expect(run.refuses('sudo mkfs.ext4 /dev/sdb1')).toMatch(/Proceed anyway/);
    expect(run.refuses('sudo mkfs.xfs -f /dev/sda3')).toMatch(/mounted filesystem/);
    expect(run.refuses('sudo wipefs -a /dev/sda')).toMatch(/busy/);
    run.run('sudo mount /dev/sdb1 /mnt');
    expect(run.refuses('sudo mkfs.xfs -f /dev/sdb1')).toMatch(/mounted filesystem/);
    run.run('sudo umount /mnt', 'sudo mkfs.xfs -f -L backup /dev/sdb1');
    expect(run.state.incidents.map((incident) => incident.code)).toEqual(['data-destroyed']);
    expect(run.run('sudo mount LABEL=backup /mnt', 'ls /mnt').output).toBe('');
  });

  it.each(['sudo mkfs.ext4 -F /dev/sdb', 'sudo wipefs -a /dev/sdb'])('%s on the whole disk destroys DATA too', (line) => {
    expect(loggedIn().run(line).state.incidents).toHaveLength(1);
  });

  it('shows an empty partition after an installation on the wrong disk', () => {
    const run = installed().act({ type: 'set_boot', choice: 'cdrom-once' }, { type: 'bmc_power', op: 'soft' }, { type: 'bmc_power', op: 'on' })
      .act({ type: 'installer_network', network: { nic: 'eno1', ip: '10.20.30.51', prefix: 24, gateway: '10.20.30.1', dns: '10.20.10.53', hostname: 'srv-backup01' } }, { type: 'installer_disk', disk: 'sda' }, { type: 'installer_start' }, { type: 'console_reboot' }).logIn();
    expect(run.run('lsblk').output).toMatch(/sda\s+36\.3T\s+disk[\s\S]*sdb\s+447\.1G\s+disk$/);
    expect(run.state.incidents.map((incident) => incident.code)).toEqual(['data-destroyed']);
  });

  it.each([
    ['sudo rm -rf /srv/backup/repo/*/', true],
    ['sudo rm -rf /srv/backup/*/config', true],
    ['sudo rm -rf /srv/*/repo/snap*', true],
    ['sudo rm -rf /srv/backup/config/*/', false],
    ['sudo rm -f /srv/backup/config/*.yml', false],
  ])('expands * in every part of a path: %s', (line, destroys) => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup', 'sudo mount /dev/sdb1 /srv/backup', line);
    expect(run.state.incidents.map((incident) => incident.code)).toEqual(destroys ? ['data-destroyed'] : []);
  });

  it('treats a path with .. as the place it leads to, in fstab and in the service configuration', () => {
    const run = loggedIn().run('sudo mkdir -p /srv/backup', "echo 'LABEL=backup /srv/x/../backup/ xfs defaults 0 0' | sudo tee -a /etc/fstab", 'sudo dnf install -y nebula-backup', 'sudo mount -a');
    const config = run.read('/srv/backup/config/nebula-backup.yml').replace('/srv/backup/repo', '/srv/backup/../backup/repo/');
    run.save('/etc/nebula-backup/nebula-backup.yml', config).run('sudo systemctl enable --now nebula-backup', 'sudo reboot').logIn();
    expect(run.state.system!.lastBoot).toEqual({ dataAtBackupPath: true, serviceActive: true });
    expect(run.run('nebula-backup status').output).toMatch(/42/);
  });
});
