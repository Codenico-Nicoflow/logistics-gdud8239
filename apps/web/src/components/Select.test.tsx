// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Select } from './ui';

function Harness({ count }: { count: number }) {
  const [value, setValue] = useState<string>('');
  const options = [{ value: '', label: 'בחרו' }, ...Array.from({ length: count }, (_, i) => ({ value: `v${i}`, label: i === 3 ? 'מאג' : `פריט ${i}` }))];
  return (
    <>
      <Select label="פריט" value={value} onChange={setValue} options={options} />
      <output data-testid="picked">{value}</output>
    </>
  );
}

afterEach(cleanup);

describe('Select', () => {
  it('stays a native select for a short list', () => {
    render(<Harness count={3} />);
    expect(screen.getByRole('combobox').tagName).toBe('SELECT');
  });

  it('gets a search box for a long list and picks the filtered option', () => {
    render(<Harness count={20} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'פריט' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'מאג' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.click(screen.getByRole('option').querySelector('button') as HTMLButtonElement);
    expect(screen.getByTestId('picked').textContent).toBe('v3');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
