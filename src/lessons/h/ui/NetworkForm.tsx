import { useId, useState, type FormEvent } from 'react';
import { isHostname, isIpv4 } from '../engine';
import type { NetworkConfig, NicId } from '../types';

type Field = 'ip' | 'prefix' | 'gateway' | 'dns' | 'hostname';
type Draft = Record<Field, string> & { nic: NicId };

const fields: { key: Field; label: string; numeric?: boolean }[] = [
  { key: 'ip', label: 'Địa chỉ IP' },
  { key: 'prefix', label: 'Prefix', numeric: true },
  { key: 'gateway', label: 'Gateway' },
  { key: 'dns', label: 'DNS' },
  { key: 'hostname', label: 'Tên máy' },
];

function problem(field: Field, value: string): string | null {
  if (!value) return 'Chưa nhập.';
  if (field === 'prefix') return /^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 32 ? null : 'Prefix là số từ 1 tới 32.';
  if (field === 'hostname') return isHostname(value) ? null : 'Chỉ dùng chữ cái, số và dấu gạch ngang.';
  return isIpv4(value) ? null : 'Không phải địa chỉ IPv4.';
}

/** The same form serves the installer and the running system. It checks syntax only, never the records. */
export function NetworkForm({ value, submitLabel, onSubmit, onCancel }: { value: NetworkConfig | null; submitLabel: string; onSubmit: (value: NetworkConfig) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>({
    nic: value?.nic ?? 'eno1', ip: value?.ip ?? '', prefix: value ? String(value.prefix) : '', gateway: value?.gateway ?? '', dns: value?.dns ?? '', hostname: value?.hostname ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const change = (key: Field, text: string) => {
    setDraft((current) => ({ ...current, [key]: text }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = { ip: draft.ip.trim(), prefix: draft.prefix.trim(), gateway: draft.gateway.trim(), dns: draft.dns.trim(), hostname: draft.hostname.trim() };
    const found: Partial<Record<Field, string>> = {};
    for (const { key } of fields) {
      const message = problem(key, clean[key]);
      if (message) found[key] = message;
    }
    setErrors(found);
    if (Object.keys(found).length === 0) onSubmit({ ...clean, nic: draft.nic, prefix: Number(clean.prefix) });
  };
  return (
    <form className="lesson-h-network-form" onSubmit={submit} noValidate>
      <div className="lesson-h-network-grid">
        <div>
          <label htmlFor={`${id}-nic`}>Cổng</label>
          <select id={`${id}-nic`} value={draft.nic} onChange={(event) => setDraft((current) => ({ ...current, nic: event.target.value as NicId }))}>
            <option value="eno1">eno1 (có link)</option>
            <option value="eno2">eno2 (không có link)</option>
          </select>
        </div>
        {fields.map(({ key, label, numeric }) => (
          <div key={key}>
            <label htmlFor={`${id}-${key}`}>{label}</label>
            <input id={`${id}-${key}`} value={draft[key]} onChange={(event) => change(key, event.target.value)} inputMode={numeric ? 'numeric' : undefined} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `${id}-${key}-error` : undefined} />
            {errors[key] ? <p id={`${id}-${key}-error`} className="lesson-h-field-error">{errors[key]}</p> : null}
          </div>
        ))}
      </div>
      <div className="lesson-h-console-actions">
        <button className="button button-primary" type="submit">{submitLabel}</button>
        <button className="button button-quiet" type="button" onClick={onCancel}>Quay lại</button>
      </div>
    </form>
  );
}
