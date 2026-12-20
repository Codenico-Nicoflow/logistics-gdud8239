// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChipBar } from './ui';

const lit = (name: string): boolean => screen.getByRole('link', { name }).className.includes('text-white');

const chips = [
  { to: '/r', label: 'מסכם' },
  { to: '/r/counts', label: 'ספירה' },
  { to: '/r/movements', label: 'תנועות' },
];

function mount(at: string) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <ChipBar chips={chips} />
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe('ChipBar', () => {
  it('lights the chip of the open address and no other', () => {
    mount('/r/counts');
    expect(lit('ספירה')).toBe(true);
    expect(lit('מסכם')).toBe(false);
  });

  it('moves the light when another chip is pressed', () => {
    mount('/r');
    fireEvent.click(screen.getByRole('link', { name: 'תנועות' }));
    expect(lit('תנועות')).toBe(true);
    expect(lit('מסכם')).toBe(false);
  });

  it('treats the hub address with a trailing slash as the first chip', () => {
    mount('/r/');
    expect(lit('מסכם')).toBe(true);
  });

  it('gives a phone one dropdown of the same screens, on the open one, that navigates', () => {
    mount('/r/counts');
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('/r/counts');
    expect([...select.options].map((o) => o.textContent)).toEqual(['מסכם', 'ספירה', 'תנועות']);
    fireEvent.change(select, { target: { value: '/r/movements' } });
    expect(lit('תנועות')).toBe(true);
  });
});
