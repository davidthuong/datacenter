export type TerminalCommand =
  | { type: 'help' }
  | { type: 'nms' }
  | { type: 'ping'; ip: string }
  | { type: 'pdu'; pdu: 'a' | 'b' }
  | { type: 'ipmi'; machine: string; operation?: 'status' | 'on' | 'soft' | 'off' | 'cycle' | 'reset' }
  | { type: 'ssh'; target: string }
  | { type: 'exit' }
  | { type: 'hostname' }
  | { type: 'shell_help' }
  | { type: 'sudo_shutdown' }
  | { type: 'sudo_poweroff' }
  | { type: 'unknown'; command: string };

export function tokenize(line: string): string[] {
  return line.trim().split(/\s+/).filter(Boolean);
}

export function parseTerminalCommand(line: string): TerminalCommand {
  const tokens = tokenize(line);
  if (!tokens.length) return { type: 'unknown', command: '' };
  const lower = tokens.map((token) => token.toLocaleLowerCase());
  const command = lower[0];
  if (command === 'help' || command === '?') return tokens.length === 1 ? { type: 'help' } : { type: 'unknown', command: tokens[0] };
  if (command === 'nms' && tokens.length === 1) return { type: 'nms' };
  if (command === 'ping' && tokens.length === 2) return { type: 'ping', ip: tokens[1] };
  if (command === 'pdu' && tokens.length === 2 && /^(?:a|b)$/i.test(tokens[1])) return { type: 'pdu', pdu: lower[1] as 'a' | 'b' };
  if (command === 'ipmi' && (tokens.length === 2 || tokens.length === 4) && (tokens.length === 2 || lower[2] === 'power')) {
    const operation = tokens.length === 4 ? lower[3] : undefined;
    if (operation && !['status', 'on', 'soft', 'off', 'cycle', 'reset'].includes(operation)) return { type: 'unknown', command: tokens[0] };
    return { type: 'ipmi', machine: tokens[1], ...(operation ? { operation: operation as 'status' | 'on' | 'soft' | 'off' | 'cycle' | 'reset' } : {}) };
  }
  if (command === 'ssh' && tokens.length === 2) return { type: 'ssh', target: tokens[1] };
  if (command === 'exit' && tokens.length === 1) return { type: 'exit' };
  if (command === 'hostname' && tokens.length === 1) return { type: 'hostname' };
  if (command === 'sudo' && lower[1] === 'shutdown' && lower[2] === '-h' && lower[3] === 'now' && tokens.length === 4) return { type: 'sudo_shutdown' };
  if (command === 'sudo' && lower[1] === 'poweroff' && tokens.length === 2) return { type: 'sudo_poweroff' };
  return { type: 'unknown', command: tokens[0] };
}

export function terminalHelp(target: 'laptop' | 'ssh' = 'laptop'): string {
  if (target === 'ssh') {
    return [
      'hostname — xem tên máy',
      'sudo shutdown -h now — tắt máy an toàn',
      'sudo poweroff — tắt máy an toàn',
      'exit — về laptop',
      'help — xem trợ giúp terminal máy',
    ].join('\n');
  }
  return [
    'help / ? — trợ giúp laptop',
    'nms — xem 12 địa chỉ trong giám sát',
    'ping <ip> — kiểm tra một địa chỉ',
    'pdu <a|b> — xem tải và các ổ PDU',
    'ipmi <máy> — xem nguồn và PSU',
    'ipmi <máy> power <status|on|soft> — xem hoặc điều khiển nguồn',
    'ssh <máy|IP dữ liệu> — vào terminal máy',
    'exit — về laptop',
  ].join('\n');
}
