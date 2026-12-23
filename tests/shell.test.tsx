import { fireEvent, render, screen, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { lessonA } from '../src/lessons/a';
import { lessonB } from '../src/lessons/b';
import { getLessonStatus, hintSetKey, loadProgress, saveProgress } from '../src/shell/progress';

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    cols = 80;
    open() { /* no-op */ }
    write() { /* no-op */ }
    focus() { /* no-op */ }
    onData() { return { dispose() { /* no-op */ } }; }
    dispose() { /* no-op */ }
  }
  return { Terminal: MockTerminal };
});
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));

afterEach(() => cleanup());
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
});

function navigate(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('lesson shell routing and registry', () => {
  it('renders the menu at the root route and routes to lesson A', async () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Chọn một bài thực hành' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bài A/ }));
    expect(window.location.hash).toBe('#/bai/a');
    expect(await screen.findByText('Ổ cứng hỏng')).toBeInTheDocument();
  });

  it('shows the menu for an unknown hash and follows browser Back to it', () => {
    navigate('#/not-a-lesson');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Chọn một bài thực hành' })).toBeInTheDocument();
    navigate('#/bai/b');
    expect(screen.getByText('Web nội bộ')).toBeInTheDocument();
    act(() => window.history.back());
    navigate('');
    expect(screen.getByRole('heading', { name: 'Chọn một bài thực hành' })).toBeInTheDocument();
  });

  it('loads legacy lesson A progress without a hintsUsed field', () => {
    const action = { type: 'check_backup' as const };
    window.localStorage.setItem(lessonA.storageKey, JSON.stringify({ version: 1, actions: [action] }));
    const loaded = loadProgress(lessonA);
    expect(loaded.valid).toBe(true);
    expect(loaded.state.backupChecked).toBe(true);
    expect(loaded.hintsUsed).toBe(0);
  });

  it('keeps progress storage separate per lesson', () => {
    saveProgress(lessonA, [{ type: 'check_backup' }], 1);
    saveProgress(lessonB, [], 2);
    expect(window.localStorage.getItem(lessonA.storageKey)).toContain('check_backup');
    expect(window.localStorage.getItem(lessonB.storageKey)).toContain('"hintsUsed":2');
    expect(window.localStorage.getItem(lessonA.storageKey)).not.toBe(window.localStorage.getItem(lessonB.storageKey));
  });

  it('loads cumulative hints above one hint set without clamping the total', () => {
    const key = hintSetKey(lessonA.hints(lessonA.createState()));
    saveProgress(lessonA, [], 5, window.localStorage, { [key]: 1 });
    const loaded = loadProgress(lessonA);
    expect(loaded.hintsUsed).toBe(5);
    expect(loaded.hintLevels[key]).toBe(1);
  });

  it('reveals one hint level per explicit click and persists the count', () => {
    navigate('#/bai/a');
    render(<App />);
    expect(screen.queryByText(/Bắt đầu bằng việc kiểm tra/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Gợi ý \(1\// }));
    expect(screen.getByText(/Bắt đầu bằng việc kiểm tra/)).toBeInTheDocument();
    expect(window.localStorage.getItem(lessonA.storageKey)).toContain('"hintsUsed":1');
  });

  it('changes hints after a mistaken healthy-drive pull', () => {
    navigate('#/bai/a');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Khe 0,/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Rút ổ khỏi khe 0' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận rút' }));
    fireEvent.click(screen.getByRole('button', { name: /Gợi ý \(1\// }));
    expect(screen.getByText(/rút một ổ lành/i)).toBeInTheDocument();
  });

  it('shows menu status as chưa làm, đang làm, and updates to result status', () => {
    render(<App />);
    expect(screen.getAllByText('chưa làm').length).toBe(4);
    window.localStorage.setItem(lessonA.storageKey, JSON.stringify({ version: 1, actions: [{ type: 'check_backup' }] }));
    cleanup();
    render(<App />);
    expect(screen.getByText('đang làm')).toBeInTheDocument();
    expect(getLessonStatus(lessonA)).toBe('đang làm');
  });

  it('marks a completed saved lesson as đạt', () => {
    const actions = [
      { type: 'check_backup' as const }, { type: 'view_drive' as const, slot: 2 }, { type: 'pull_drive' as const, slot: 2 },
      { type: 'insert_drive' as const, slot: 2, driveId: 'spare-sas-1200' }, { type: 'advance_time' as const, minutes: 60 },
      { type: 'submit_ticket' as const, serial: 'NEB-SAS-26A003', notes: 'Đã xử lý.' },
    ];
    saveProgress(lessonA, actions, 0);
    expect(getLessonStatus(lessonA)).toBe('đạt');
  });
});
