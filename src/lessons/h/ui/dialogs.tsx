import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

/** Modal frame: moves focus in, closes on Escape and gives the focus back. */
function ModalFrame({ className, labelledBy, initialFocus, onClose, children }: { className: string; labelledBy: string; initialFocus: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode }) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    initialFocus.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [initialFocus]);
  return (
    <div className="lesson-h-modal-backdrop" role="presentation">
      <div className={className} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>{children}</div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: { title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <ModalFrame className="lesson-h-confirm" labelledBy="lesson-h-confirm-title" initialFocus={cancelRef} onClose={onCancel}>
      <h2 id="lesson-h-confirm-title">{title}</h2>
      <p>{message}</p>
      <div className="lesson-h-modal-actions">
        <button ref={cancelRef} className="button button-quiet" type="button" onClick={onCancel}>Hủy</button>
        <button className="button button-primary" type="button" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </ModalFrame>
  );
}

export interface OpenFile {
  path: string;
  content: string;
  via: 'console' | 'ssh';
  readOnly: boolean;
}

export function FileEditor({ file, onChange, onSave, onClose }: { file: OpenFile; onChange: (content: string) => void; onSave: () => void; onClose: () => void }) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const place = file.via === 'console' ? 'Console của máy' : 'Phiên SSH';
  return (
    <ModalFrame className="lesson-h-editor" labelledBy="lesson-h-editor-title" initialFocus={textRef} onClose={onClose}>
      <span className="lesson-h-product-label">{file.readOnly ? 'XEM FILE' : 'SỬA FILE'}</span>
      <h2 id="lesson-h-editor-title">{file.path}</h2>
      <textarea ref={textRef} aria-label={`Nội dung ${file.path}`} value={file.content} readOnly={file.readOnly} onChange={(event) => onChange(event.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" />
      <div className="lesson-h-editor-foot">
        <span>{place}{file.readOnly ? ' · chỉ đọc, không có quyền ghi' : ''}</span>
        <div className="lesson-h-modal-actions">
          <button className="button button-quiet" type="button" onClick={onClose}>Đóng</button>
          {file.readOnly ? null : <button className="button button-primary" type="button" onClick={onSave}>Lưu file</button>}
        </div>
      </div>
    </ModalFrame>
  );
}
