// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { resetClosedRunsForTests, useFlowSteps } from './useFlowSteps';

type Step = 'pick' | 'basket' | 'sign' | 'done';
const STEPS: readonly Step[] = ['pick', 'basket', 'sign', 'done'];

let api: ReturnType<typeof useFlowSteps<Step>> | null = null;
let nav: ReturnType<typeof useNavigate> | null = null;
let path = '';

function Flow({ initial = 'pick' }: { initial?: Step }) {
  api = useFlowSteps<Step>('test', STEPS, initial);
  nav = useNavigate();
  path = useLocation().pathname;
  return <p data-testid="step">{api.step}</p>;
}

function mount(initial: Step = 'pick') {
  render(
    <MemoryRouter initialEntries={['/before', '/flow']} initialIndex={1}>
      <Flow initial={initial} />
    </MemoryRouter>,
  );
}

const step = (): string => screen.getByTestId('step').textContent ?? '';
const run = (fn: () => void): void => act(fn);

beforeEach(() => resetClosedRunsForTests());
afterEach(() => cleanup());

describe('useFlowSteps', () => {
  it('walks back one step at a time with the system back, then leaves the screen', () => {
    mount();
    run(() => api?.go('basket'));
    run(() => api?.go('sign'));
    expect(step()).toBe('sign');
    run(() => nav?.(-1));
    expect(step()).toBe('basket');
    run(() => nav?.(-1));
    expect(step()).toBe('pick');
    run(() => nav?.(-1));
    expect(path).toBe('/before');
  });

  it('the on-screen back is the same as the system back', () => {
    mount();
    run(() => api?.go('basket'));
    run(() => api?.go('sign'));
    run(() => api?.back('basket'));
    expect(step()).toBe('basket');
    run(() => nav?.(1));
    expect(step()).toBe('sign');
  });

  it('a screen opened mid-flow (a resumed draft) moves back in place instead of leaving the app', () => {
    mount('basket');
    expect(step()).toBe('basket');
    run(() => api?.back('pick'));
    expect(step()).toBe('pick');
    expect(path).toBe('/flow');
    run(() => nav?.(-1));
    expect(path).toBe('/before');
  });

  it('back from a signed form starts a fresh one and never reopens the submitted basket', () => {
    mount();
    run(() => api?.go('basket'));
    run(() => api?.go('sign'));
    run(() => api?.finish('done'));
    expect(step()).toBe('done');
    run(() => nav?.(-1));
    expect(step()).toBe('pick');
    expect(path).toBe('/flow');
    // Forward cannot step into the signed run either.
    run(() => nav?.(1));
    expect(step()).toBe('pick');
  });

  it('keeps whatever else the entry carries', () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/flow', state: { handedOver: 'x' } }]}>
        <Flow />
        <StateProbe />
      </MemoryRouter>,
    );
    run(() => api?.go('basket'));
    expect(probe).toMatchObject({ handedOver: 'x' });
  });
});

let probe: unknown = null;
function StateProbe() {
  probe = useLocation().state;
  return null;
}
