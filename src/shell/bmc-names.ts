/**
 * What the buttons of the fictional Nebula RMC are called on real servers.
 * Checked against the iDRAC9 and iLO 5 user guides; labels move between firmware versions.
 */
export const bmcNames = {
  on: { idrac: 'Power On System', ilo: 'Momentary Press' },
  soft: { idrac: 'Graceful Shutdown', ilo: 'Momentary Press' },
  force: { idrac: 'Power Off System', ilo: 'Press and Hold' },
  reset: { idrac: 'Reset System (warm boot)', ilo: 'Reset' },
  log: { idrac: 'System Event Log, Lifecycle Log', ilo: 'Integrated Management Log' },
  handled: { idrac: 'không có nút tương đương, Clear Log xóa hẳn System Event Log', ilo: 'Mark as Repaired' },
  memory: { idrac: 'Memory', ilo: 'Memory' },
  locator: { idrac: 'System ID LED', ilo: 'UID' },
  console: { idrac: 'Virtual Console', ilo: 'Integrated Remote Console' },
  media: { idrac: 'Virtual Media', ilo: 'Virtual Media' },
  boot: { idrac: 'First Boot Device, Boot Once', ilo: 'Boot Order, One-Time Boot' },
} as const;

export type BmcName = keyof typeof bmcNames;

export const bmcFirmwareNote = 'Tên nút có thể khác theo phiên bản firmware.';
export const bmcNamesNote = `${bmcFirmwareNote} Console và ổ ảo từ xa trên server rack thường cần bản quyền: iDRAC Enterprise hoặc Datacenter, iLO Advanced.`;
