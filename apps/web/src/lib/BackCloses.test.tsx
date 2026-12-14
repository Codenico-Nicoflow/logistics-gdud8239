// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import { Modal } from '../components/ui';

function idx(): number {
  const s: unknown = window.history.state;
  return typeof s === 'object' && s !== null && 'idx' in s && typeof s.idx === 'number' ? s.idx : -1;
}

function Page() {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      {open && (
        <Modal onClose={() => setOpen(false)}>
          <p>dialog</p>
          <button onClick={() => setOpen(false)}>done</button>
          <button
            onClick={() => {
              setOpen(false);
              navigate('/elsewhere');
            }}
          >
            go
          </button>
          <button onClick={() => setInner(true)}>confirm</button>
          {inner && (
            <Modal role="alertdialog" onClose={() => setInner(false)}>
              <p>sure?</p>
            </Modal>
          )}
        </Modal>
      )}
    </>
  );
}

function mount(): number {
  window.history.replaceState(null, '', '/page');
  render(
    <BrowserRouter>
      <Page />
    </BrowserRouter>,
  );
  return idx();
}

afterEach(cleanup);

describe('back and dialogs', () => {
  it('back closes the dialog and leaves the page where it was', async () => {
    const start = mount();
    fireEvent.click(screen.getByText('open'));
    expect(idx()).toBe(start + 1);
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByText('dialog')).toBeNull());
    expect(window.location.pathname).toBe('/page');
    expect(idx()).toBe(start);
  });

  it('closed by its own button, the dialog takes its entry back off history', async () => {
    const start = mount();
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('done'));
    await waitFor(() => expect(idx()).toBe(start));
    expect(screen.queryByText('dialog')).toBeNull();
  });

  it('back closes only the topmost of two dialogs: a confirmation is cancelled, its dialog stays', async () => {
    const start = mount();
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('confirm'));
    expect(idx()).toBe(start + 2);
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByText('sure?')).toBeNull());
    expect(screen.getByText('dialog')).toBeTruthy();
  });

  it('never undoes a navigation made from inside the dialog', async () => {
    mount();
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('go'));
    await new Promise((r) => setTimeout(r, 20));
    expect(window.location.pathname).toBe('/elsewhere');
  });
});
