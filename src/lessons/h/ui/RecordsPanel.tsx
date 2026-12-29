import { backupRecord, serverRecords } from '../engine';

const details: [string, string][] = [
  ['Tên máy', backupRecord.hostname],
  ['Mạng', `${backupRecord.nic} · ${backupRecord.ip}/${backupRecord.prefix}`],
  ['Gateway', backupRecord.gateway],
  ['DNS', backupRecord.dns],
  ['Hệ điều hành', backupRecord.os],
  ['Kho tải ISO', backupRecord.mirror],
  ...backupRecord.volumes.map((volume): [string, string] => [volume.disk, `${volume.name} · ${volume.raid} · ${volume.size}`]),
  ['DATA', `phân vùng xfs, gắn tại ${backupRecord.dataMount}`],
  ['Dịch vụ', `${backupRecord.service}, chạy lúc ${backupRecord.schedule} hằng đêm`],
  ['Kho backup', backupRecord.repository],
  ['File cấu hình', backupRecord.config],
  ['Bản lưu cấu hình', `${backupRecord.savedConfig} trên DATA`],
  ['Máy được backup', backupRecord.clients.join(', ')],
];

export function RecordsPanel() {
  return (
    <div className="lesson-h-record-sheet">
      <h2>Hồ sơ máy chủ</h2>
      <table className="lesson-h-record-table">
        <thead><tr><th scope="col">Máy</th><th scope="col">BMC</th><th scope="col">Serial</th><th scope="col">IP dữ liệu</th></tr></thead>
        <tbody>{serverRecords.map((record) => <tr key={record.id}><th scope="row">{record.name}</th><td data-label="BMC">{record.bmcIp}</td><td data-label="Serial">{record.serial}</td><td data-label="IP dữ liệu">{record.dataIp}</td></tr>)}</tbody>
      </table>
      <h3>{backupRecord.name}</h3>
      <dl>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  );
}
