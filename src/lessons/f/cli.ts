import type { CliMode, SwitchId } from './types';

export type CliParseError = 'ambiguous' | 'invalid' | 'incomplete';

export function parseCliCommand(line: string): string[] {
  return line.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
}

/** IOS accepts a space between the interface family and its number. */
export function parseSwitchInterface(value: string, switchId: SwitchId, knownPorts: Record<string, unknown>): string | undefined {
  const normalized = value.toLocaleLowerCase().replace(/\s+/g, '');
  const match = normalized.match(/^(?:gi|gig|g|gigabitethernet)1\/0\/?(\d+)$/);
  if (!match) return undefined;
  const id = `${switchId}-port-${Number(match[1])}`;
  return knownPorts[id] ? id : undefined;
}

export function formatSwitchPrompt(switchId: SwitchId, mode: Exclude<CliMode, 'laptop'>): string {
  const suffix = mode === 'config' ? '(config)' : mode === 'interface' ? '(config-if)' : '';
  return `${switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'}${suffix}# `;
}

export function switchName(switchId: SwitchId): string {
  return switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT';
}

export function interfaceName(portId: string): string {
  const match = portId.match(/port-(\d+)$/);
  return match ? `Gi1/0/${match[1]}` : portId;
}

export function resolveKeyword(input: string, keywords: readonly string[]): { value?: string; error?: CliParseError } {
  const lower = input.toLocaleLowerCase();
  const matches = keywords.filter((keyword) => keyword.startsWith(lower));
  if (matches.length === 1) return { value: matches[0] };
  if (matches.length > 1) return { error: 'ambiguous' };
  return { error: 'invalid' };
}

export function mergeInterfaceTokens(tokens: string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (/^(?:g|gi|gig|gigabitethernet)$/i.test(token) && /^1\/0\/?\d+$/i.test(tokens[index + 1] ?? '')) {
      result.push(`${token}${tokens[index + 1]}`);
      index += 1;
    } else {
      result.push(token);
    }
  }
  return result;
}

const MODE_KEYWORDS: Record<CliMode, readonly string[]> = {
  laptop: ['help', 'nms', 'ping', 'ssh', 'exit'],
  exec: ['show', 'configure', 'write', 'copy', 'interface', 'exit', 'help', 'enable'],
  config: ['interface', 'exit', 'end', 'do', 'help', 'show', 'write', 'copy'],
  interface: ['switchport', 'shutdown', 'show', 'description', 'no', 'exit', 'end', 'do', 'help', 'interface'],
};

/** Resolve only the first command word. Subcommands are resolved by the engine's command tree. */
export function resolveTopLevel(mode: CliMode, token: string): { value?: string; error?: CliParseError } {
  return resolveKeyword(token, MODE_KEYWORDS[mode]);
}

export function invalidCaret(tokens: string[], badIndex: number): string {
  const before = tokens.slice(0, badIndex).join(' ');
  const column = before.length + (before ? 1 : 0);
  return `${' '.repeat(column)}^`;
}

export function helpFor(mode: CliMode): string {
  if (mode === 'laptop') {
    return [
      'help / ? — trợ giúp laptop (lệnh có thể viết tắt)',
      'nms — xem 12 địa chỉ trong giám sát',
      'ping <ip> — kiểm tra một địa chỉ',
      'ssh <switch> — vào console switch',
      'exit — rời console',
    ].join('\n');
  }
  if (mode === 'exec') {
    return [
      'show interfaces status — xem trạng thái cổng (có thể viết tắt)',
      'show vlan brief — xem VLAN và các cổng access',
      'show mac address-table — xem MAC đang cắm trên switch này',
      'show running-config — xem cấu hình đang chạy',
      'show startup-config — xem cấu hình đã lưu',
      'show logging — xem nhật ký sự kiện',
      'configure terminal — vào cấu hình (có thể viết tắt)',
      'write memory / copy running-config startup-config — lưu cấu hình',
      'exit — rời switch',
    ].join('\n');
  }
  if (mode === 'config') {
    return [
      'Các lệnh có thể viết tắt bằng tiền tố duy nhất.',
      'interface <cổng> — chọn cổng (có thể viết tắt)',
      'do <lệnh exec> — chạy lệnh exec trong cấu hình',
      'exit — về exec',
      'end — về exec',
      'help / ? — xem lệnh hợp lệ',
    ].join('\n');
  }
  return [
    'Các lệnh có thể viết tắt bằng tiền tố duy nhất.',
    'switchport access vlan <1-4094> — đặt VLAN access',
    'switchport mode access — đặt mode access',
    'description <chữ> — đặt mô tả cổng',
    'no description — xóa mô tả',
    'shutdown / no shutdown — tắt hoặc mở cổng',
    'interface <cổng> — chuyển sang cổng khác',
    'do <lệnh exec> — chạy lệnh exec trong cấu hình',
    'exit / end — rời cấu hình cổng',
  ].join('\n');
}

export function isExecOnly(command: string): boolean {
  return ['show', 'write', 'copy', 'ping'].includes(command);
}
