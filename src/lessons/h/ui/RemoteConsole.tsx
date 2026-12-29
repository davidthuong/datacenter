import { useState } from 'react';
import { consoleText, installerDisks, readFile } from '../engine';
import type { ServerRecord } from '../scenario';
import type { Action, State } from '../types';
import { ConfirmDialog, type OpenFile } from './dialogs';
import { NetworkForm } from './NetworkForm';

type Dispatch = (action: Action) => void;

function Installer({ state, dispatch }: { state: State; dispatch: Dispatch }) {
  const [page, setPage] = useState<'hub' | 'network' | 'disk'>('hub');
  const [confirming, setConfirming] = useState(false);
  const { network, disk } = state.installer;
  const target = installerDisks.find((item) => item.id === disk);
  if (page === 'network') {
    return (
      <div className="lesson-h-installer">
        <h3>Mạng và tên máy</h3>
        <NetworkForm value={network} submitLabel="Lưu" onCancel={() => setPage('hub')} onSubmit={(value) => { dispatch({ type: 'installer_network', network: value }); setPage('hub'); }} />
      </div>
    );
  }
  if (page === 'disk') {
    return (
      <div className="lesson-h-installer">
        <h3>Ổ đích</h3>
        <fieldset className="lesson-h-disk-list">
          <legend className="sr-only">Chọn ổ đích</legend>
          {installerDisks.map((item) => (
            <label key={item.id} className={disk === item.id ? 'is-selected' : ''}>
              <input type="radio" name="lesson-h-disk" checked={disk === item.id} onChange={() => dispatch({ type: 'installer_disk', disk: item.id })} />
              <strong>{item.id}</strong>
              <span>{item.size}</span>
              <span>{item.model}</span>
              <span>còn trống {item.free}</span>
            </label>
          ))}
        </fieldset>
        <div className="lesson-h-console-actions"><button className="button button-primary" type="button" onClick={() => setPage('hub')}>Xong</button></div>
      </div>
    );
  }
  return (
    <div className="lesson-h-installer">
      <p>Tài khoản <code>admin</code> và khoá SSH của laptop đã điền sẵn.</p>
      <div className="lesson-h-installer-hub">
        <button type="button" onClick={() => setPage('network')}>
          <strong>Mạng và tên máy</strong>
          <span>{network ? `${network.hostname} · ${network.nic} · ${network.ip}/${network.prefix}` : 'Chưa đặt'}</span>
        </button>
        <button type="button" onClick={() => setPage('disk')}>
          <strong>Ổ đích</strong>
          <span>{target ? `${target.id} · ${target.size} · ${target.model}` : 'Chưa chọn'}</span>
        </button>
      </div>
      <div className="lesson-h-console-actions">
        <button className="button button-primary" type="button" onClick={() => { if (network && target) setConfirming(true); else dispatch({ type: 'installer_start' }); }}>Bắt đầu cài</button>
      </div>
      {confirming && target ? <ConfirmDialog title="Bắt đầu cài?" message={`Mọi dữ liệu trên ${target.id} (${target.size}) sẽ bị xoá.`} confirmLabel="Xoá ổ và cài" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); dispatch({ type: 'installer_start' }); }} /> : null}
    </div>
  );
}

function OwnConsoleActions({ state, dispatch, onOpenFile }: { state: State; dispatch: Dispatch; onOpenFile: (file: OpenFile) => void }) {
  const [editingNetwork, setEditingNetwork] = useState(false);
  const reboot = <button className="button button-primary" type="button" onClick={() => dispatch({ type: 'console_reboot' })}>Khởi động lại</button>;
  switch (state.screen) {
    case 'installer': return <Installer state={state} dispatch={dispatch} />;
    case 'no-boot': case 'install-failed': case 'install-done': return <div className="lesson-h-console-actions">{reboot}</div>;
    case 'emergency': return (
      <div className="lesson-h-console-actions">
        <button className="button button-quiet" type="button" onClick={() => onOpenFile({ path: '/etc/fstab', content: readFile(state, 'console', '/etc/fstab') ?? '', via: 'console', readOnly: false })}>Sửa /etc/fstab</button>
        {reboot}
      </div>
    );
    case 'os': return editingNetwork
      ? <div className="lesson-h-installer"><h3>Cấu hình mạng</h3><NetworkForm value={state.system!.network} submitLabel="Áp dụng" onCancel={() => setEditingNetwork(false)} onSubmit={(value) => { dispatch({ type: 'console_network', network: value }); setEditingNetwork(false); }} /></div>
      : <div className="lesson-h-console-actions"><button className="button button-quiet" type="button" onClick={() => setEditingNetwork(true)}>Sửa cấu hình mạng</button></div>;
    default: return null;
  }
}

export function RemoteConsole({ state, record, powered, dispatch, onOpenFile }: { state: State; record: ServerRecord; powered: boolean; dispatch: Dispatch; onOpenFile: (file: OpenFile) => void }) {
  return (
    <div className="lesson-h-monitor">
      <div className="lesson-h-monitor-top"><i className={powered ? 'is-on' : ''} /><span>Console từ xa</span><span>{record.serial}</span></div>
      <pre>{consoleText(state, record.id)}</pre>
      {record.id === 'srv-bak01' ? <OwnConsoleActions key={state.screen} state={state} dispatch={dispatch} onOpenFile={onOpenFile} /> : null}
    </div>
  );
}
