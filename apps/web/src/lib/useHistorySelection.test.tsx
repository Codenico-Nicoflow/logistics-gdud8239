// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { useHistorySelection } from './useHistorySelection';
import { useUrlTab } from './useUrlTab';

let select: ((id: string | null) => void) | null = null;
let setTab: ((t: 'a' | 'b') => void) | null = null;
let navigate: NavigateFunction | null = null;
let path = '';

function Screen({ initial = null }: { initial?: string | null }) {
  const [selected, choose] = useHistorySelection('row', initial);
  const [tab, chooseTab] = useUrlTab('tab', ['a', 'b'] as const, 'a');
  select = choose;
  setTab = chooseTab;
  navigate = useNavigate();
  const l = useLocation();
  path = l.pathname + l.search;
  return (
    <p data-testid="out">
      {selected ?? 'list'}|{tab}
    </p>
  );
}

function mount(narrow: boolean, initial: string | null = null): void {
  vi.stubGlobal('matchMedia', () => ({ matches: narrow }));
  render(
    <MemoryRouter initialEntries={['/before', '/screen']} initialIndex={1}>
      <Screen initial={initial} />
    </MemoryRouter>,
  );
}

const out = (): string => screen.getByTestId('out').textContent ?? '';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('list and detail', () => {
  it('on a phone, back from the detail returns to the list, and the next back leaves', () => {
    mount(true);
    act(() => select?.('s1'));
    expect(out()).toBe('s1|a');
    act(() => navigate?.(-1));
    expect(out()).toBe('list|a');
    act(() => navigate?.(-1));
    expect(path).toBe('/before');
  });

  it('on a phone, the on-screen "back to the list" is the same back', () => {
    mount(true);
    act(() => select?.('s1'));
    act(() => select?.(null));
    expect(out()).toBe('list|a');
    act(() => navigate?.(-1));
    expect(path).toBe('/before');
  });

  it('on a wide screen picking replaces, so back leaves however many rows were clicked', () => {
    mount(false);
    act(() => select?.('s1'));
    act(() => select?.('s2'));
    act(() => select?.('s3'));
    expect(out()).toBe('s3|a');
    act(() => navigate?.(-1));
    expect(path).toBe('/before');
  });

  it('a row handed over on arrival is shown, and "back to the list" stays on the screen', () => {
    mount(true, 's9');
    expect(out()).toBe('s9|a');
    act(() => select?.(null));
    expect(out()).toBe('list|a');
    expect(path).toBe('/screen');
  });
});

describe('tabs', () => {
  it('a tab is in the address, and back ignores it', () => {
    mount(true);
    act(() => setTab?.('b'));
    expect(out()).toBe('list|b');
    expect(path).toBe('/screen?tab=b');
    act(() => setTab?.('a'));
    expect(path).toBe('/screen');
    act(() => navigate?.(-1));
    expect(path).toBe('/before');
  });

  it('a tab switch keeps the picked row', () => {
    mount(true);
    act(() => select?.('s1'));
    act(() => setTab?.('b'));
    expect(out()).toBe('s1|b');
  });
});
