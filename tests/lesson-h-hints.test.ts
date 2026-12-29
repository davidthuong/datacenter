import { describe, expect, it } from 'vitest';
import { apply, createState, evaluate, nextStep } from '../src/lessons/h/engine';
import type { Action, State } from '../src/lessons/h/types';
import { configured, FSTAB_LINE, installed, loggedIn, NETWORK, Run } from './lesson-h-run';

const ISO = 'nebula-linux-12.4-x86_64.iso';
const MKDIR = 'sudo mkdir -p /srv/backup';
const ADD_LINE = `echo '${FSTAB_LINE}' | sudo tee -a /etc/fstab`;
const CONFIG = '/etc/nebula-backup/nebula-backup.yml';

const toInstaller = (run: Run, file = ISO, choice: 'cdrom-once' | 'cdrom-always' = 'cdrom-once') => run.act({ type: 'open_bmc', ip: '10.20.99.51' }, { type: 'mount_media', file }, { type: 'set_boot', choice }, { type: 'console_reboot' });
const fill = (run: Run) => run.act({ type: 'installer_network', network: NETWORK }, { type: 'installer_disk', disk: 'sdb' }, { type: 'installer_start' });
const download = () => new Run().run(`wget -c http://mirror.nebula.lan/iso/${ISO}`);
const level3 = (run: Run) => nextStep(run.state).hints[2];

/** Does literally what level 3 says until nothing is left. */
function follow(state: State): { state: State; steps: number } {
  const seen = new Set<string>();
  for (let steps = 0; steps < 60; steps += 1) {
    const { hints, actions } = nextStep(state);
    expect(new Set(hints).size).toBe(3);
    expect(hints.join('\n')).not.toMatch(/undefined|null|\[object|srv-bak01|StrictHostKeyChecking/);
    if (!actions.length) return { state, steps };
    for (const action of actions) {
      if (action.type === 'command') expect(hints[2].split('\n')).toContain(action.line);
      if (action.type === 'save_file') expect(hints[2]).toContain(action.content.trimEnd());
      if (action.type === 'bmc_power' && (action.op === 'reset' || action.op === 'force')) expect(state.screen).not.toBe('os');
      const result = apply(state, action);
      expect(result.ok, `${JSON.stringify(action)}: ${result.output}\n${hints[2]}`).toBe(true);
      state = result.state;
    }
    const key = JSON.stringify({ ...state, minutes: 0 });
    expect(seen.has(key), `goes round in circles at: ${hints[2]}`).toBe(false);
    seen.add(key);
  }
  throw new Error('more than 60 steps');
}

describe('Lesson H hints', () => {
  it('lead from the start to a passed lesson', () => {
    const { state, steps } = follow(createState());
    expect(evaluate(state).passed).toBe(true);
    expect(state.incidents).toEqual([]);
    expect(steps).toBeLessThan(35);
  });

  const situations: [string, () => Run, RegExp, string[]?][] = [
    ['another server page is open', () => new Run().act({ type: 'open_bmc', ip: '10.20.99.61' }), /NB1-61E3P9/],
    ['the image is incomplete', () => new Run().act({ type: 'open_bmc', ip: '10.20.99.51' }), /wget -c/],
    ['the image is gone', () => new Run().act({ type: 'open_bmc', ip: '10.20.99.51' }).run(`rm ${ISO}`), /curl -O/],
    ['the installer runs from an incomplete image', () => toInstaller(new Run()), /tải chưa xong/],
    ['the installation stopped at 63%', () => fill(toInstaller(new Run())), /hỏng ở ổ đích hay ở đĩa cài/],
    ['the image was ejected during the installation', () => toInstaller(download()).act({ type: 'eject_media' }), /Bấm Gắn|bấm Gắn/],
    ['an old release is attached', () => new Run().act({ type: 'open_bmc', ip: '10.20.99.51' }, { type: 'mount_media', file: 'nebula-linux-10.9-x86_64.iso' }).run(`wget -c http://mirror.nebula.lan/iso/${ISO}`), /không phải bản 12\.4/],
    ['the installer of the old release runs', () => toInstaller(download(), 'nebula-linux-10.9-x86_64.iso'), /không phải bản 12\.4/],
    ['the old release is installed', () => fill(toInstaller(download(), 'nebula-linux-10.9-x86_64.iso')).act({ type: 'console_reboot' }), /Nebula Linux 10\.9, hồ sơ ghi 12\.4/],
    ['DATA is chosen as the target', () => toInstaller(download()).act({ type: 'installer_network', network: NETWORK }, { type: 'installer_disk', disk: 'sda' }), /VD 0, mảng DATA/],
    ['the installer has a wrong address', () => toInstaller(download()).act({ type: 'installer_network', network: { ...NETWORK, ip: '10.20.30.15' } }), /đang khác: Địa chỉ IP/],
    ['the machine always boots from the CD', () => fill(toInstaller(download(), ISO, 'cdrom-always')), /Bình thường \(ổ đĩa\)/],
    ['it came back to the installer', () => fill(toInstaller(download(), ISO, 'cdrom-always')).act({ type: 'console_reboot' }), /Không cần cài lại/],
    ['the machine is off', () => installed().act({ type: 'bmc_power', op: 'soft' }), /Bật nguồn/],
    ['the gateway is wrong', () => installed({ ...NETWORK, gateway: '10.20.30.254' }), /Gateway \(10\.20\.30\.254\)/],
    ['the address belongs to another server', () => installed({ ...NETWORK, ip: '10.20.30.42' }), /Địa chỉ IP \(10\.20\.30\.42\)/, ['safety']],
    ['the DNS is wrong', () => installed({ ...NETWORK, dns: '8.8.8.8' }).logIn(), /DNS \(8\.8\.8\.8\)/],
    ['the image is still attached', () => installed(), /bấm Gỡ/],
    ['the old key is still known', () => installed().act({ type: 'eject_media' }), /ssh-keygen -R srv-backup01/],
    ['the key question is open', () => installed().act({ type: 'eject_media' }).run('ssh-keygen -R srv-backup01', 'ssh srv-backup01'), /Fingerprint[\s\S]*yes$/],
    ['another partition is mounted', () => loggedIn().run(MKDIR, 'sudo mount /dev/sda1 /srv/backup').act({ type: 'eject_media' }), /không phải DATA/],
    ['the terminal stands in the wrong mount', () => loggedIn().run(MKDIR, 'sudo mount /dev/sda1 /srv/backup', 'cd /srv/backup').act({ type: 'eject_media' }), /cd \/$/],
    ['a partition hides /etc', () => loggedIn().run('sudo mount /dev/sda1 /etc').act({ type: 'eject_media' }), /umount \/etc$/],
    ['a partition hides the parent directory', () => configured().run('sudo mount /dev/sda1 /srv').act({ type: 'eject_media' }), /umount \/srv$/],
    ['DATA hides the configuration directory', () => configured().run('sudo mount /dev/sdb1 /etc/nebula-backup').act({ type: 'eject_media' }), /umount \/etc\/nebula-backup$/],
    ['a partition hides the saved configuration', () => configured().run('sudo mount /dev/sda2 /srv/backup/config', 'sudo rm /etc/nebula-backup/nebula-backup.yml').act({ type: 'eject_media' }), /umount \/srv\/backup\/config$/],
    ['fstab hides /etc at every boot', () => configured().run("echo '/dev/sda1 /etc auto nofail 0 0' | sudo tee -a /etc/fstab", 'sudo reboot').act({ type: 'eject_media' }).logIn(), /umount \/etc$/],
    ['a file took the place of the directory', () => loggedIn().run('sudo cp /etc/fstab /srv/backup').act({ type: 'eject_media' }), /không phải thư mục/],
    ['DATA is mounted by hand', () => loggedIn().run(MKDIR, 'sudo mount /dev/sdb1 /srv/backup').act({ type: 'eject_media' }), /Gắn tay sẽ mất/],
    ['fstab uses a device name', () => loggedIn().run(MKDIR, "echo '/dev/sdb1 /srv/backup xfs defaults 0 0' | sudo tee -a /etc/fstab", 'sudo mount -a').act({ type: 'eject_media' }), /\/dev\/sdX có thể đổi/],
    ['that device name stopped the boot', () => loggedIn().run(MKDIR, "echo '/dev/sdb1 /srv/backup xfs defaults 0 0' | sudo tee -a /etc/fstab", 'sudo reboot'), /Sửa \/etc\/fstab/],
    ['fstab lost the system lines', () => loggedIn().run(MKDIR, `echo '${FSTAB_LINE}' | sudo tee /etc/fstab`).act({ type: 'eject_media' }), /ba dòng gốc/],
    ['fstab does not end with a line break', () => { const run = loggedIn().run(MKDIR); return run.save('/etc/fstab', run.read('/etc/fstab').trimEnd()).act({ type: 'eject_media' }); }, /sudo nano \/etc\/fstab/],
    ['DATA is read-only and in use', () => loggedIn().run(MKDIR, `${ADD_LINE.replace('defaults', 'ro')}`, 'sudo mount -a', 'sudo dnf install -y nebula-backup', `sudo cp /srv/backup/config/nebula-backup.yml ${CONFIG}`, 'sudo systemctl enable --now nebula-backup').act({ type: 'eject_media' }), /systemctl stop nebula-backup/],
    ['the default configuration runs', () => loggedIn().run(MKDIR, ADD_LINE, 'sudo mount -a', 'sudo dnf install -y nebula-backup', 'sudo systemctl enable --now nebula-backup').act({ type: 'eject_media' }), /sudo cp \/srv\/backup\/config/],
    ['the saved configuration is gone', () => loggedIn().run(MKDIR, ADD_LINE, 'sudo mount -a', 'sudo dnf install -y nebula-backup', 'sudo rm -r /srv/backup/config').act({ type: 'eject_media' }), /- srv-web02$/],
    ['the configuration directory is gone', () => configured().run('sudo rm -r /etc/nebula-backup').act({ type: 'eject_media' }), /mkdir -p \/etc\/nebula-backup/],
    ['the service still uses the old file', () => loggedIn().run(MKDIR, ADD_LINE, 'sudo mount -a', 'sudo dnf install -y nebula-backup', 'sudo systemctl enable --now nebula-backup', `sudo cp /srv/backup/config/nebula-backup.yml ${CONFIG}`).act({ type: 'eject_media' }), /systemctl restart nebula-backup/],
    ['the service failed', () => loggedIn().run('sudo dnf install -y nebula-backup', 'sudo mount /dev/sdb1 /mnt', `sudo cp /mnt/config/nebula-backup.yml ${CONFIG}`, 'sudo systemctl enable --now nebula-backup', MKDIR, ADD_LINE, 'sudo mount -a').act({ type: 'eject_media' }), /không có thư mục kho/],
    ['the repository is on the system disk', () => loggedIn().run('sudo dnf install -y nebula-backup', 'sudo mount /dev/sdb1 /mnt', `sudo cp /mnt/config/nebula-backup.yml ${CONFIG}`, 'sudo mkdir -p /srv/backup/repo', 'sudo systemctl enable --now nebula-backup', ADD_LINE, 'sudo mount -a').act({ type: 'eject_media' }), /nằm trên ổ hệ điều hành/],
    ['the service is not enabled', () => configured().run('sudo systemctl disable nebula-backup').act({ type: 'eject_media' }), /systemctl enable nebula-backup$/],
    ['the reboot is missing', () => configured().act({ type: 'eject_media' }), /sudo reboot$/],
    ['nobody looked after the reboot', () => configured().run('sudo reboot').logIn().act({ type: 'eject_media' }), /nebula-backup snapshots$/],
    ['another server was switched off', () => new Run().act({ type: 'open_bmc', ip: '10.20.99.62' }, { type: 'bmc_power', op: 'force' }), /SRV-WEB02/, ['safety']],
  ];

  it.each(situations)('when %s', (_name, build, hint, failing = []) => {
    const run = build();
    expect(nextStep(run.state).hints.join('\n')).toMatch(hint);
    const { state } = follow(run.state);
    expect(evaluate(state).criteria.filter((item) => !item.passed).map((item) => item.id)).toEqual(failing);
  });

  it('sends the learner back to the laptop when the next command belongs there', () => {
    const run = fill(toInstaller(new Run(), 'nebula-linux-10.9-x86_64.iso')).act({ type: 'console_reboot' }).logIn();
    expect(level3(run)).toMatch(/\nexit$/);
  });

  it('says plainly that lost backups end the attempt', () => {
    const run = loggedIn().run('sudo wipefs -a /dev/sdb');
    expect(nextStep(run.state)).toEqual({ hints: [expect.any(String), expect.stringMatching(/không lấy lại được/), expect.stringMatching(/Làm lại/)], actions: [] });
  });

  it('keeps the same text for the same situation, whatever the clock says', () => {
    const later: Action = { type: 'command', line: 'curl -O http://mirror.nebula.lan/iso/nebula-linux-10.9-x86_64.iso' };
    const run = new Run();
    const before = nextStep(run.state).hints;
    expect(nextStep(run.act(later).state).hints).toEqual(before);
  });
});
