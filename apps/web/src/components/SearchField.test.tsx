// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { he } from '../i18n/he';
import { SearchField } from './ui';

afterEach(cleanup);

const input = (): HTMLInputElement => screen.getByPlaceholderText('חיפוש') as HTMLInputElement;

/** A parent that keeps the committed query, like every screen that owns a search. */
function Owner({ onValue }: { onValue?: (v: string) => void }) {
  const [q, setQ] = useState('');
  return (
    <SearchField
      value={q}
      onSearch={(v) => {
        setQ(v);
        onValue?.(v);
      }}
      placeholder="חיפוש"
      debounceMs={0}
    />
  );
}

/** A parent whose echo of the committed value arrives late, the way a render that lags behind the typing does. */
function LateEcho({ release }: { release: { current: (() => void) | null } }) {
  const [q, setQ] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  release.current = () => pending !== null && setQ(pending);
  return <SearchField value={q} onSearch={setPending} placeholder="חיפוש" debounceMs={0} />;
}

describe('SearchField', () => {
  it('commits what is typed after the pause', async () => {
    const seen: string[] = [];
    render(<Owner onValue={(v) => seen.push(v)} />);
    fireEvent.change(input(), { target: { value: 'דנה' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(seen).toEqual(['דנה']);
  });

  it('keeps a trailing space in the field while the trimmed text is committed, so a full name can be typed', async () => {
    render(<Owner />);
    fireEvent.change(input(), { target: { value: 'דנה ' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(input().value).toBe('דנה ');
  });

  it('does not lose text typed after a commit but before the parent echoes that commit back', async () => {
    const release: { current: (() => void) | null } = { current: null };
    render(<LateEcho release={release} />);
    fireEvent.change(input(), { target: { value: 'ab' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    // The commit "ab" has gone to the parent, which has not echoed it yet. Meanwhile one more letter is typed.
    fireEvent.change(input(), { target: { value: 'abc' } });
    // Now the stale echo of "ab" arrives. It must not overwrite what was typed since.
    await act(async () => release.current?.());
    expect(input().value).toBe('abc');
  });

  it('follows the parent when it changes the value itself, such as a clear', async () => {
    function Clearable() {
      const [q, setQ] = useState('');
      return (
        <>
          <SearchField value={q} onSearch={setQ} placeholder="חיפוש" debounceMs={0} />
          <button type="button" onClick={() => setQ('')}>
            איפוס חיצוני
          </button>
        </>
      );
    }
    render(<Clearable />);
    fireEvent.change(input(), { target: { value: 'דנה' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    fireEvent.click(screen.getByRole('button', { name: 'איפוס חיצוני' }));
    expect(input().value).toBe('');
  });

  it('clears itself and tells the parent with its clear button and with Escape', async () => {
    const seen: string[] = [];
    render(<Owner onValue={(v) => seen.push(v)} />);
    fireEvent.change(input(), { target: { value: 'דנה' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    fireEvent.click(screen.getByRole('button', { name: he.common.clear }));
    expect(input().value).toBe('');
    expect(seen.at(-1)).toBe('');
    fireEvent.change(input(), { target: { value: 'רון' } });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().value).toBe('');
    expect(seen.at(-1)).toBe('');
  });

  it('commits at once on Enter and with the search button', async () => {
    const seen: string[] = [];
    render(<Owner onValue={(v) => seen.push(v)} />);
    fireEvent.change(input(), { target: { value: 'גל' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(seen).toContain('גל');
    fireEvent.change(input(), { target: { value: 'עדי' } });
    fireEvent.click(screen.getByRole('button', { name: he.common.search }));
    expect(seen).toContain('עדי');
  });
});
