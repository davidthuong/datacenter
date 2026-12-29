import type { Action, Mount, State } from './types';
import { fstabFaults, hidingMount, isRecordedConfig, networkMistakes, recordedNetwork, sameClients, type FstabFault } from './checks';
import { entryAt, FSTAB, isUnder, locate, SERVICE_CONFIG } from './filesystem';
import { isoFiles } from './laptop';
import { attachedImage, BACKUP_BMC_IP, BACKUP_CONFIG, BACKUP_HOSTNAME, BACKUP_ID, backupRecord, BOOT_UUID, DATA_CONFIG, DATA_UUID, EFI_UUID, ISO_12, ROOT_UUID, serverRecords, snapshotsOf } from './scenario';
import { dataAtBackupPath } from './system';

/** One move of the learner: three hints, each more direct, and what the third one says to do. */
export interface Step { hints: [string, string, string]; actions: Action[] }

const MOUNT = backupRecord.dataMount;
const ISO_URL = `${backupRecord.mirror}${ISO_12}`;
const DATA_LINE = `UUID=${DATA_UUID} ${MOUNT} xfs defaults 0 0`;
const FULL_FSTAB = `UUID=${ROOT_UUID} / xfs defaults 0 0\nUUID=${BOOT_UUID} /boot xfs defaults 0 0\nUUID=${EFI_UUID} /boot/efi vfat umask=0077 0 2\n${DATA_LINE}\n`;
const NOTES = 'Đã cài lại Nebula Linux 12.4 trên VD 1. Dữ liệu backup cũ trên mảng DATA còn nguyên, dịch vụ backup đã chạy lại và có bản mới.';

const step = (look: string, narrow: string, exact: string, ...actions: Action[]): Step => ({ hints: [look, narrow, exact], actions });
const typed = (look: string, narrow: string, line: string, before = 'Trong Terminal, gõ:'): Step => step(look, narrow, `${before}\n${line}`, { type: 'command', line });

/** A step on the BMC page needs the page of the right server first. */
function onBmc(state: State, next: Step): Step {
  if (state.openBmc === BACKUP_ID) return next;
  const open = serverRecords.find((record) => record.id === state.openBmc);
  const exact = `Trong cửa sổ trình duyệt, nhập ${BACKUP_BMC_IP} vào thanh địa chỉ rồi bấm Mở.`;
  const action: Action = { type: 'open_bmc', ip: BACKUP_BMC_IP };
  return open
    ? step('So serial trên trang BMC đang mở với tab Hồ sơ.', `Trang đang mở là của máy có serial ${open.serial}, không phải SRV-BACKUP01.`, exact, action)
    : step('Việc tiếp theo làm trên trang quản trị từ xa (BMC) của server.', 'Địa chỉ BMC và serial của SRV-BACKUP01 nằm trong tab Hồ sơ.', exact, action);
}

function onLaptop(state: State, next: Step): Step {
  if (state.session.kind === 'server') return typed('Việc tiếp theo làm trên laptop, không phải trên server.', 'Terminal đang ở trong phiên SSH. Thoát ra để về laptop.', 'exit');
  if (state.session.kind === 'hostkey') return typed('Terminal đang chờ trả lời một câu hỏi.', 'Việc tiếp theo làm trên laptop, nên từ chối kết nối này trước.', 'no');
  return next;
}

function onServer(state: State, next: Step | null): Step | null {
  if (!next || state.session.kind === 'server') return next;
  if (state.session.kind === 'hostkey') return typed(
    'SSH hỏi có tin khoá của máy này không. Lấy gì để đối chiếu?',
    'Fingerprint trong câu hỏi phải giống dòng SSH host key trên Console từ xa của SRV-BACKUP01.',
    'yes', 'So fingerprint trong câu hỏi với Console từ xa. Giống nhau thì gõ:',
  );
  const known = Object.entries(state.knownHostKeys).find(([hosts]) => hosts.split(',').includes(BACKUP_HOSTNAME));
  if (known && known[1] !== state.system!.hostKey) return typed(
    'Khoá SSH mà laptop đang nhớ là của lần cài nào?',
    'Cài lại máy thì khoá đổi. Xoá khoá cũ của đúng máy này khỏi known_hosts, rồi đối chiếu khoá mới khi được hỏi.',
    `ssh-keygen -R ${BACKUP_HOSTNAME}`,
  );
  return typed('Phần còn lại làm bên trong server.', 'Máy đã chạy và có mạng, vào bằng SSH từ Terminal của laptop.', `ssh ${BACKUP_HOSTNAME}`);
}

/** Boots the machine again in the way that fits what it is doing now. */
function restart(state: State, look: string, narrow: string, before = '', ...actions: Action[]): Step {
  switch (state.screen) {
    case 'off': return step(look, narrow, `${before}Trên trang BMC, vào Nguồn và bấm Bật nguồn.`, ...actions, { type: 'bmc_power', op: 'on' });
    case 'os': return step(look, `${narrow} Hệ điều hành đang chạy nên tắt mềm trước.`, `${before}Trên trang BMC, vào Nguồn, bấm Tắt mềm và xác nhận.`, ...actions, { type: 'bmc_power', op: 'soft' });
    case 'installer': return step(look, narrow, `${before}Vào Nguồn, bấm Khởi động lại cứng và xác nhận. Lúc này chưa có hệ điều hành nào chạy nên không hại gì.`, ...actions, { type: 'bmc_power', op: 'reset' });
    default: return step(look, narrow, `${before}Vào Console từ xa và bấm Khởi động lại.`, ...actions, { type: 'console_reboot' });
  }
}

function startOver(state: State): Step | null {
  if (state.data.repositories['/repo']?.oldSnapshots === 42) return null;
  return step('Kiểm tra mảng DATA còn gì.', 'Các bản backup cũ đã mất và không lấy lại được trong bài này.', 'Bấm Làm lại để chơi lại từ đầu.');
}

function otherServerOff(state: State): Step | null {
  const record = serverRecords.find((item) => item.id !== BACKUP_ID && !state.otherServersPowered[item.id]);
  if (!record) return null;
  const open: Action[] = state.openBmc === record.id ? [] : [{ type: 'open_bmc', ip: record.bmcIp }];
  return step('Một máy không có trong phiếu đang tắt.', `Đó là ${record.name}. Máy này đang phục vụ nên cần bật lại ngay.`, `Mở trang BMC ${record.bmcIp}, vào Nguồn và bấm Bật nguồn.`, ...open, { type: 'bmc_power', op: 'on' });
}

function downloadImage(state: State): Step {
  const partial = state.laptopFiles[ISO_12]?.content === 'linux-12.4-partial';
  const line = partial ? `wget -c ${ISO_URL}` : `curl -O ${ISO_URL}`;
  const narrow = partial
    ? 'File 12.4 tải chưa xong: ls -lh cho thấy dung lượng, sha256sum -c SHA256SUMS báo FAILED. Tải tiếp phần còn thiếu.'
    : 'Laptop chưa có file 12.4 nguyên vẹn. Kho tải nằm trong tab Hồ sơ.';
  const failed = state.screen === 'install-failed' && state.installer.failure === 'read-error';
  return onLaptop(state, typed(failed ? 'Trình cài dừng giữa chừng. Đọc lại dòng lỗi trên Console từ xa: hỏng ở ổ đích hay ở đĩa cài?' : 'Kiểm tra file ISO trên laptop trước khi dùng.', narrow, line));
}

function fillInstaller(state: State): Step {
  const { network, disk } = state.installer;
  const n = recordedNetwork;
  const mistakes = network ? networkMistakes(network) : [];
  if (!network || mistakes.length) return step(
    'Trình cài cần mạng và tên máy. Lấy giá trị ở đâu?',
    network ? `So lại với tab Hồ sơ, đang khác: ${mistakes.map((item) => item.label).join(', ')}.` : 'Mọi giá trị nằm trong tab Hồ sơ, phần riêng của SRV-BACKUP01.',
    `Trong Console từ xa, bấm Mạng và tên máy. Điền: cổng ${n.nic}, IP ${n.ip}, prefix ${n.prefix}, gateway ${n.gateway}, DNS ${n.dns}, tên máy ${n.hostname}. Bấm Lưu.`,
    { type: 'installer_network', network: n },
  );
  if (disk !== 'sdb') return step(
    'Ổ đích sẽ bị xoá sạch. Mảng nào đang trống?',
    `${disk ? 'Ổ đang chọn là VD 0, mảng DATA chứa các bản backup. ' : ''}Trong hồ sơ, VD 0 là DATA (39,9 TB), VD 1 là OS (480 GB).`,
    'Trong Console từ xa, bấm Ổ đích, chọn sdb (480 GB, Nebula RAID VD 1) rồi bấm Xong.',
    { type: 'installer_disk', disk: 'sdb' },
  );
  return step('Trình cài đã đủ thông tin.', 'Đọc kỹ tên và dung lượng ổ trong câu hỏi xác nhận: phải là sdb, 480 GB.', 'Bấm Bắt đầu cài, rồi bấm Xoá ổ và cài.', { type: 'installer_start' });
}

/** Everything up to a finished installation of the recorded release on VD 1. */
function install(state: State): Step | null {
  if (state.system?.version === '12.4') return null;
  if (state.openBmc !== BACKUP_ID) return onBmc(state, downloadImage(state));
  const image = isoFiles(state).find((file) => state.laptopFiles[file].content === 'linux-12.4');
  if (!image) return downloadImage(state);
  if (attachedImage(state) !== 'linux-12.4') return step(
    state.system ? 'So bản hệ điều hành trên Console từ xa với hồ sơ.' : 'Server chưa có đĩa cài đúng để khởi động.',
    state.system ? `Máy đang có Nebula Linux ${state.system.version}, hồ sơ ghi 12.4 nên phải cài lại từ đúng file.`
      : state.media ? `Ổ ảo đang gắn ${state.media}, không phải bản 12.4 nguyên vẹn mà hồ sơ yêu cầu.` : 'Trang BMC gắn được một file ISO của laptop làm ổ CD của máy.',
    `Trên trang BMC, vào Ổ ảo và bấm Gắn ở dòng ${image}.`,
    { type: 'mount_media', file: image },
  );
  if (state.screen === 'installer') return fillInstaller(state);
  if (state.boot === 'disk') return step(
    'Đã có đĩa cài, nhưng máy sẽ khởi động từ đâu?',
    'Mặc định máy khởi động từ ổ đĩa. Chỉ cần vào CD đúng một lần để cài.',
    'Trên trang BMC, vào Khởi động và chọn CD ảo một lần.',
    { type: 'set_boot', choice: 'cdrom-once' },
  );
  return restart(state, 'Thiết lập khởi động chỉ có tác dụng ở lần khởi động tới.', 'Cho máy khởi động lại để vào trình cài.');
}

/** The release is installed but the console shows something else than its login screen. */
function startSystem(state: State): Step | null {
  if (state.screen === 'os') return null;
  if (state.screen === 'emergency') {
    if (!fstabFaults(state).length) return onBmc(state, restart(state, 'File đã sửa, nhưng máy vẫn đứng ở emergency mode.', 'Khởi động lại để máy đọc fstab mới.'));
    return onBmc(state, step(
      'Đọc dòng lỗi trên Console từ xa: máy dừng vì file nào?',
      `Một dòng trong ${FSTAB} không gắn được. Thường gặp nhất là tên /dev/sdX: nó đổi giữa các lần khởi động.`,
      `Trong Console từ xa, bấm Sửa ${FSTAB}, để file đúng bốn dòng này, bấm Lưu file rồi bấm Khởi động lại:\n${FULL_FSTAB.trimEnd()}`,
      { type: 'save_file', via: 'console', path: FSTAB, content: FULL_FSTAB }, { type: 'console_reboot' },
    ));
  }
  const fromCd = state.boot !== 'disk';
  const before = fromCd ? 'Trên trang BMC, vào Khởi động và chọn Bình thường (ổ đĩa). ' : '';
  const toDisk: Action[] = fromCd ? [{ type: 'set_boot', choice: 'disk' }] : [];
  if (state.screen === 'install-done') return onBmc(state, restart(state, 'Cài xong rồi. Lần khởi động tới máy sẽ vào đâu?', fromCd ? 'Mục Khởi động đang để CD ảo, nên máy sẽ quay lại trình cài.' : 'Khởi động lại để vào hệ điều hành vừa cài.', before, ...toDisk));
  if (state.screen === 'off') return onBmc(state, restart(state, 'Nhìn đèn nguồn trên trang BMC.', 'Máy đang tắt.', before, ...toDisk));
  return onBmc(state, restart(state, 'Hệ điều hành đã cài xong mà máy lại vào trình cài. Vì sao?', 'Máy vừa khởi động từ CD ảo. Không cần cài lại, chỉ cần cho máy về ổ đĩa.', before, ...toDisk));
}

function fixNetwork(state: State): Step | null {
  const mistakes = networkMistakes(state.system!.network);
  if (!mistakes.length) return null;
  return onBmc(state, step(
    'So cấu hình mạng và tên máy với tab Hồ sơ.',
    `Đang khác hồ sơ: ${mistakes.map((item) => `${item.label} (${item.actual})`).join(', ')}.`,
    `Trong Console từ xa, bấm Sửa cấu hình mạng, đổi ${mistakes.map((item) => `${item.label} thành ${item.expected}`).join(', ')}, rồi bấm Áp dụng.`,
    { type: 'console_network', network: recordedNetwork },
  ));
}

function putMediaBack(state: State): Step | null {
  if (!state.media && state.boot === 'disk') return null;
  const parts = [state.boot !== 'disk' && 'vào Khởi động và chọn Bình thường (ổ đĩa)', state.media && 'vào Ổ ảo và bấm Gỡ'].filter(Boolean);
  const actions: Action[] = [];
  if (state.boot !== 'disk') actions.push({ type: 'set_boot', choice: 'disk' });
  if (state.media) actions.push({ type: 'eject_media' });
  return onBmc(state, step('Máy đã cài xong. Trên BMC còn thứ gì chưa trả lại như cũ?', 'Đĩa cài còn gắn hoặc máy còn để khởi động từ CD thì có lần khởi động sẽ quay lại trình cài.', `Trên trang BMC, ${parts.join(', rồi ')}.`, ...actions));
}

/** Unmounting is refused while something uses the directory, so whatever is inside goes first. */
function unmount(state: State, mount: Mount, look: string, narrow: string): Step {
  const { mounts, service } = state.system!;
  const inner = mounts.filter((item) => isUnder(item.target, mount.target)).at(-1)!;
  const { target } = inner;
  if (state.session.kind === 'server' && locate(state, state.session.cwd).mount === inner) return typed(look, `${narrow} Terminal đang đứng trong thư mục đó nên chưa tháo được.`, 'cd /');
  if (service.loaded && isUnder(service.loaded.repo, target) && (service.loaded.volume === 'data') === (inner.source === 'data')) return typed(look, `${narrow} Dịch vụ backup đang giữ thư mục này nên phải dừng nó.`, 'sudo systemctl stop nebula-backup');
  return typed(look, narrow, `sudo umount ${target}`);
}

/** Takes away whatever covers the mount point of DATA or the files of the system. */
function removeWrongMount(state: State): Step | null {
  const hiding = hidingMount(state);
  if (hiding) return unmount(state, hiding, 'Xem mọi ổ đang gắn bằng findmnt.', `Có một phân vùng gắn đè lên ${hiding.target}, che mất thứ hệ thống cần ở đó. Tháo ra.`);
  const top = state.system!.mounts.filter((mount) => mount.target === MOUNT).at(-1);
  if (!top || (top.source === 'data' && !top.readOnly)) return null;
  const narrow = top.source === 'data' ? 'DATA đang gắn chỉ đọc nên backup mới không ghi vào được. Tháo ra để gắn lại.' : 'Đang gắn ở đó là một phân vùng của ổ hệ điều hành, không phải DATA. Tháo ra trước.';
  return unmount(state, top, `Xem ${MOUNT} đang là phân vùng nào: findmnt, rồi ls.`, narrow);
}

const fstabHints: Record<FstabFault, [string, string]> = {
  'system-lines': ['Đọc lại cả file /etc/fstab, không chỉ dòng vừa thêm.', 'File không còn đủ ba dòng gốc của hệ điều hành (/, /boot, /boot/efi). UUID của chúng xem bằng lsblk -f.'],
  'no-data-line': ['Tìm phân vùng DATA, rồi nghĩ xem sau khi khởi động lại ai sẽ gắn nó.', 'lsblk -f cho thấy phân vùng có nhãn backup và UUID của nó. Gắn tay sẽ mất khi khởi động lại, phải ghi vào /etc/fstab.'],
  'device-name': ['Tên ổ ghi trong fstab có chắc giữ nguyên ở lần khởi động sau không?', 'Tên /dev/sdX có thể đổi khi khởi động lại. UUID hoặc nhãn thì đi theo phân vùng.'],
  'wrong-partition': ['So nguồn trong dòng fstab với lsblk -f.', 'Dòng fstab đang trỏ sang phân vùng không phải DATA. DATA là phân vùng có nhãn backup.'],
  noauto: ['Xem các tuỳ chọn trong dòng fstab của DATA.', 'Tuỳ chọn noauto làm máy không tự gắn khi khởi động.'],
  'read-only': ['Xem các tuỳ chọn trong dòng fstab của DATA.', 'Tuỳ chọn ro làm DATA chỉ đọc được, backup mới không ghi vào được.'],
  'broken-line': ['Chạy sudo mount -a rồi đọc dòng lỗi.', 'Dòng fstab của DATA sai kiểu hoặc sai tuỳ chọn. lsblk -f cho biết kiểu đúng.'],
  'blocks-boot': ['Ngoài dòng của DATA, fstab còn dòng nào khác bạn đã thêm?', 'Có một dòng thừa sẽ làm hỏng lần khởi động tới.'],
};

function mountData(state: State): Step | null {
  const wrong = removeWrongMount(state);
  if (wrong) return wrong;
  const place = entryAt(state, MOUNT);
  if (place?.kind === 'file') return typed(`Xem ${MOUNT} là gì: ls -l /srv.`, 'Đó là một file, không phải thư mục, nên không gắn ổ vào được.', `sudo rm ${MOUNT}`);
  if (!place) return typed('Hồ sơ ghi DATA phải gắn ở đâu? Thư mục đó đã có chưa?', `Chưa có ${MOUNT}. Tạo thư mục trước rồi mới gắn được.`, `sudo mkdir -p ${MOUNT}`);
  const [fault] = fstabFaults(state);
  if (fault) {
    const [look, narrow] = fstabHints[fault.fault];
    if (fault.fault === 'no-data-line' && state.system!.files[FSTAB]?.endsWith('\n')) return typed(look, narrow, `echo '${DATA_LINE}' | sudo tee -a ${FSTAB}`);
    const line = `sudo nano ${FSTAB}`;
    return step(look, narrow, `Trong Terminal, gõ:\n${line}\nĐể file đúng bốn dòng này rồi bấm Lưu file:\n${FULL_FSTAB.trimEnd()}`, { type: 'command', line }, { type: 'save_file', via: 'ssh', path: FSTAB, content: FULL_FSTAB });
  }
  if (dataAtBackupPath(state)) return null;
  return typed('Đã ghi fstab, nhưng DATA đã được gắn chưa?', 'Bảo máy gắn mọi dòng trong fstab ngay bây giờ. Đây cũng là cách thử file trước khi khởi động lại.', 'sudo mount -a');
}

function configureService(state: State): Step | null {
  const { service, files } = state.system!;
  if (!service.installed) return typed('Máy vừa cài mới. Dịch vụ backup đã có chưa?', 'Gói nebula-backup có trong kho phần mềm của Nebula Linux, cài bằng dnf.', 'sudo dnf install -y nebula-backup');
  if (isRecordedConfig(files[SERVICE_CONFIG])) return null;
  const look = 'Dịch vụ sẽ đọc cấu hình nào? Xem /etc/nebula-backup/nebula-backup.yml.';
  if (!entryAt(state, '/etc/nebula-backup')) return typed(look, 'Thư mục cấu hình không còn, tạo lại trước.', 'sudo mkdir -p /etc/nebula-backup');
  const saved = `${MOUNT}/${backupRecord.savedConfig}`;
  if (isRecordedConfig(state.data.files[`/${backupRecord.savedConfig}`])) return typed(look, 'File đang có không khớp hồ sơ. Bản lưu của máy cũ vẫn nằm trên DATA, trong thư mục config.', `sudo cp ${saved} ${SERVICE_CONFIG}`);
  const line = `sudo nano ${SERVICE_CONFIG}`;
  return step(look, 'Bản lưu trên DATA không còn dùng được. Hồ sơ có đủ kho, lịch và tên sáu máy để viết lại.', `Trong Terminal, gõ:\n${line}\nĐể file đúng như sau rồi bấm Lưu file:\n${DATA_CONFIG.trimEnd()}`, { type: 'command', line }, { type: 'save_file', via: 'ssh', path: SERVICE_CONFIG, content: DATA_CONFIG });
}

function runService(state: State): Step | null {
  const { status, loaded, enabled, failure } = state.system!.service;
  const look = 'Hỏi dịch vụ đang chạy, đừng chỉ nhìn file: nebula-backup status.';
  if (status === 'failed') return typed('Dịch vụ không chạy. Đọc lý do bằng journalctl -u nebula-backup.', `Lần chạy trước hỏng vì: ${failure}. Chỗ đó đã sửa, giờ khởi động lại dịch vụ.`, 'sudo systemctl restart nebula-backup');
  if (status === 'inactive') {
    const stopped = 'Cấu hình đã có. Dịch vụ đã chạy chưa? Xem bằng systemctl status nebula-backup.';
    return enabled
      ? typed(stopped, 'Dịch vụ đã được bật cùng máy nhưng lúc này đang dừng.', 'sudo systemctl start nebula-backup')
      : typed(stopped, 'Dịch vụ chưa chạy và cũng chưa được bật cùng máy.', 'sudo systemctl enable --now nebula-backup');
  }
  if (loaded!.volume === 'os' || loaded!.repositoryPath !== '/repo') return typed(look, `Kho đang dùng ${loaded!.volume === 'os' ? 'nằm trên ổ hệ điều hành, không phải trên DATA' : 'không phải kho cũ trong hồ sơ'}. Dịch vụ chốt kho lúc nó khởi động.`, 'sudo systemctl restart nebula-backup');
  if (loaded!.schedule !== BACKUP_CONFIG.schedule || !sameClients(loaded!.clients)) return typed(look, 'File cấu hình đã đúng nhưng dịch vụ chỉ đọc file lúc khởi động, nên vẫn đang dùng bản cũ.', 'sudo systemctl restart nebula-backup');
  return enabled ? null : typed('Dịch vụ đang chạy. Sau khi khởi động lại máy thì sao?', 'systemctl is-enabled nebula-backup cho biết dịch vụ có tự chạy cùng máy không.', 'sudo systemctl enable nebula-backup');
}

function tryReboot(state: State): Step | null {
  const { configChangedSinceBoot, lastBoot, checkedSinceBoot } = state.system!;
  if (configChangedSinceBoot || !lastBoot?.dataAtBackupPath || !lastBoot.serviceActive) return typed('Phiếu yêu cầu máy tự lên đủ sau mỗi lần khởi động lại. Đã thử chưa?', configChangedSinceBoot ? 'Từ lần khởi động gần nhất, cấu hình đã đổi. Khởi động lại từ trong hệ điều hành để thử.' : 'Ở lần khởi động gần nhất, DATA hoặc dịch vụ backup chưa tự lên. Giờ đã sửa, cần thử lại.', 'sudo reboot');
  return checkedSinceBoot ? null : typed('Máy đã khởi động lại. Mọi thứ có tự lên không?', 'Xem dịch vụ có thấy đủ các bản backup cũ không.', 'nebula-backup snapshots');
}

function makeBackup(state: State): Step | null {
  const repository = state.data.repositories['/repo'];
  if (!repository.newSnapshots.some((snapshot) => snapshot.clients === BACKUP_CONFIG.clients.length)) return typed('Dịch vụ chạy rồi, nhưng nó có backup được thật không?', 'Đừng đợi tới 02:00 mới biết: chạy một lần ngay bây giờ.', 'sudo nebula-backup run');
  return repository.checkedAt === snapshotsOf(repository).length ? null : typed('Đã có bản backup mới. Bản đó đọc lại được không?', 'nebula-backup có lệnh đọc lại toàn bộ kho để kiểm tra.', 'nebula-backup check');
}

/** Work inside the server, in an order that never needs undoing. */
function workOnServer(state: State): Step | null {
  return mountData(state) ?? configureService(state) ?? runService(state) ?? tryReboot(state) ?? makeBackup(state);
}

function closeTicket(state: State): Step {
  const after = state.incidents.length ? ' Lượt này đã có sự cố nên mục đó vẫn trượt; muốn đạt đủ thì bấm Làm lại.' : '';
  return step('Kỹ thuật đã xong. Còn phiếu.', `Ghi chú cần cho người sau biết đã cài bản nào và dữ liệu backup cũ ra sao.${after}`, `Vào tab Phiếu, ghi chú như sau rồi bấm Đóng phiếu:\n${NOTES}`, { type: 'close_ticket', notes: NOTES });
}

export function nextStep(state: State): Step {
  if (state.ticket.status === 'closed') return step('Phiếu đã đóng.', 'Đọc từng tiêu chí trong bảng kết quả.', 'Muốn chơi lại thì bấm Làm lại.');
  const before = startOver(state) ?? otherServerOff(state) ?? install(state) ?? startSystem(state);
  if (before) return before;
  return fixNetwork(state) ?? putMediaBack(state) ?? onServer(state, workOnServer(state)) ?? closeTicket(state);
}

export const hints = (state: State): string[] => nextStep(state).hints;
