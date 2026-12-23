import type { LessonScenario, ServiceStatus, VirtualFile } from './types';

const file = (path: string, content: string, sizeGb: number, kind: VirtualFile['kind'] = 'file', owner = 'root', mode = kind === 'directory' ? 'drwxr-xr-x' : '-rw-r--r--'): VirtualFile => ({
  path,
  content,
  sizeGb,
  kind,
  owner,
  mode,
});

export const logrotateContent = `/var/log/intranet/app.log {
    daily
    rotate 7
    compress
    missingok
    notifempty
    copytruncate
}`;

export const defaultScenario: LessonScenario = {
  capacityGb: 50,
  files: {
    '/': file('/', '', 0, 'directory'),
    '/home': file('/home', '', 0, 'directory'),
    '/home/admin': file('/home/admin', '', 0, 'directory', 'admin'),
    '/var': file('/var', '', 0, 'directory'),
    '/var/log': file('/var/log', '', 0, 'directory'),
    '/var/log/intranet-app': file('/var/log/intranet-app', '', 0, 'directory'),
    '/var/log/intranet-app/app.log': file('/var/log/intranet-app/app.log', '2026-12-22T08:01:00Z request failed: No space left on device\n', 37),
    '/var/log/nginx': file('/var/log/nginx', '', 0, 'directory'),
    '/var/log/nginx/access.log': file('/var/log/nginx/access.log', '10.20.10.57 "POST /leave HTTP/1.1" 500\n', 0.5),
    '/var/log/journal': file('/var/log/journal', '', 0, 'directory'),
    '/var/log/journal/system.journal': file('/var/log/journal/system.journal', 'systemd journal\n', 0.25),
    '/etc': file('/etc', '', 0, 'directory'),
    '/etc/logrotate.d': file('/etc/logrotate.d', '', 0, 'directory'),
    '/etc/logrotate.d/intranet-app': file('/etc/logrotate.d/intranet-app', logrotateContent, 0),
    '/srv': file('/srv', '', 0, 'directory'),
    '/srv/intranet': file('/srv/intranet', '', 0, 'directory'),
    '/srv/intranet/uploads': file('/srv/intranet/uploads', '', 0, 'directory', 'app', 'drwxr-xr-x'),
    '/srv/intranet/uploads/leave-request-2026.pdf': file('/srv/intranet/uploads/leave-request-2026.pdf', 'đơn nghỉ phép\n', 4, 'file', 'app'),
    '/srv/intranet/uploads/medical-attachment.zip': file('/srv/intranet/uploads/medical-attachment.zip', 'tệp đính kèm\n', 4, 'file', 'app'),
    '/opt': file('/opt', '', 0, 'directory'),
    '/opt/intranet-app': file('/opt/intranet-app', '', 0, 'directory'),
    '/opt/intranet-app/app.bin': file('/opt/intranet-app/app.bin', 'intranet-app binary\n', 0.25),
    '/var/lib': file('/var/lib', '', 0, 'directory'),
    '/var/lib/intranet-app': file('/var/lib/intranet-app', '', 0, 'directory'),
    '/var/lib/intranet-app/data.db': file('/var/lib/intranet-app/data.db', 'database\n', 4),
  },
  services: {
    nginx: 'active' as ServiceStatus,
    'intranet-app': 'active' as ServiceStatus,
  },
  ticket: {
    id: 'INC-2026-0107',
    title: 'Intranet báo lỗi khi gửi đơn nghỉ phép',
    description: 'Em vào http://intranet.nebula.lan để xin nghỉ phép thì báo lỗi.',
  },
};

export default defaultScenario;
