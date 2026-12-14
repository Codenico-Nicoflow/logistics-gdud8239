// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { SignaturePad } from './SignaturePad';
import { he } from '../i18n/he';

const PNG = 'data:image/png;base64,AAAA';

beforeEach(() => {
  // jsdom has no canvas: a context that accepts every call is enough to exercise the pointer handling.
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 160, left: 0, top: 0, right: 300, bottom: 160, x: 0, y: 0, toJSON: () => ({}) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const canvas = (c: HTMLElement): HTMLCanvasElement => c.querySelector('canvas') as HTMLCanvasElement;

describe('SignaturePad', () => {
  it('reports the signature even when the stroke lifts before React re-renders, and when capture is unsupported', () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);
    // jsdom has no setPointerCapture, like a pointer that cannot be captured: it must not stop the stroke.
    fireEvent.pointerDown(canvas(container), { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(canvas(container), { clientX: 60, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(canvas(container), { pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(PNG);
  });

  it('keeps the signature when the window fires resize without the width changing', () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);
    fireEvent.pointerDown(canvas(container), { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(canvas(container), { clientX: 60, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(canvas(container), { pointerId: 1 });
    onChange.mockClear();
    window.dispatchEvent(new Event('resize'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('pulls the box clear of the screen edges on a touch screen, where a stroke there is taken as "back"', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }));
    vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: window.innerWidth - 14, height: 160, left: 4, top: 0, right: window.innerWidth - 10, bottom: 160, x: 4, y: 0, toJSON: () => ({}),
    });
    const { container } = render(<SignaturePad onChange={vi.fn()} />);
    const box = canvas(container).parentElement?.parentElement as HTMLElement;
    expect(box.style.paddingLeft).toBe('24px');
    expect(box.style.paddingRight).toBe('18px');
    vi.unstubAllGlobals();
  });

  it('leaves the box alone with a mouse, where there is no edge gesture', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { container } = render(<SignaturePad onChange={vi.fn()} />);
    const box = canvas(container).parentElement?.parentElement as HTMLElement;
    expect(box.style.paddingLeft).toBe('0px');
    vi.unstubAllGlobals();
  });

  it('paints back a signature already drawn in this run, so stepping back and forward does not hide it', () => {
    class LoadingImage {
      onload: (() => void) | null = null;
      set src(_: string) {
        this.onload?.();
      }
    }
    vi.stubGlobal('Image', LoadingImage);
    const { container, queryByText } = render(<SignaturePad value={PNG} onChange={vi.fn()} />);
    expect(canvas(container).className).toContain('border-field');
    expect(queryByText(he.form1008.signHere)).toBeNull();
    vi.unstubAllGlobals();
  });
});
