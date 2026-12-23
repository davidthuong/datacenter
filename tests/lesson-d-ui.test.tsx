import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LessonDWorkbench from '../src/lessons/d/Workbench';
import { createState } from '../src/lessons/d/engine';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    open() {}
    write() {}
    focus() {}
    onData() { return { dispose() {} }; }
    dispose() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));

vi.mock('../src/lessons/c/scene/RackScene', () => ({
  default: ({ variant, onAction }: { variant?: string; onAction: (action: unknown) => void }) => <section aria-label="Mô phỏng rack 3D SRV-APP02">
    <label>Đang lắp<select aria-label="Đang lắp" defaultValue="srv-bak01" onChange={(event) => onAction({ type: 'attach_rail', side: 'left', u: 16, deviceId: event.target.value })}>
      <option value="srv-bak01">SRV-BACKUP01</option><option value="srv-app03">SRV-APP03</option>
    </select></label>
    <output data-testid="scene-variant">{variant}</output>
  </section>,
}));

afterEach(() => cleanup());

describe('Lesson D shell and workbench', () => {
  it('registers the D route and menu card with its own progress key', async () => {
    window.localStorage.clear();
    window.location.hash = '#/bai/d';
    render(<App />);
    expect(await screen.findByText('Lắp bốn server mới')).toBeInTheDocument();
    expect(screen.getByText('CHG-2026-0142')).toBeInTheDocument();
    expect(window.localStorage.getItem('nebula-training-progress-d')).toBeNull();
  });

  it('renders the D workbench variant and routes the selected machine to a rail action', () => {
    const dispatch = vi.fn();
    render(<LessonDWorkbench
      state={createState()}
      prompt=""
      feedback=""
      dispatch={dispatch}
      command={() => ({ state: createState(), output: '', events: [], ok: true })}
      notify={vi.fn()}
      onRequestReset={vi.fn()}
    />);
    expect(screen.getByTestId('scene-variant')).toHaveTextContent('d');
    fireEvent.change(screen.getByRole('combobox', { name: 'Đang lắp' }), { target: { value: 'srv-app03' } });
    expect(dispatch).toHaveBeenCalledWith({ type: 'attach_rail', side: 'left', u: 16, deviceId: 'srv-app03' });
  });
});
