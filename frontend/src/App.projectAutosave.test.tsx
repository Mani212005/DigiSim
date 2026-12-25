/**
 * @file App.projectAutosave.test.tsx
 * @description Regression tests: an open project must only ever be saved with its
 * root circuit. Opening a cell (hierarchy drill-down) swaps the canvas to the cell's
 * insides, which must never be autosaved, flushed on tab close, or edited silently,
 * and actions that replace the whole canvas must ask before replacing a project.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import type { DigiNode, ProjectPatch, ProjectsApi } from './types';

const ROOT_NODES: DigiNode[] = [
  {
    id: '101',
    type: 'subckt',
    position: { x: 0, y: 0 },
    data: { label: 'Inverter', value: 0, cellName: 'INVERTER' },
  },
  {
    id: '102',
    type: 'nmos',
    position: { x: 300, y: 0 },
    data: { label: 'Root NMOS', value: 0 },
  },
];

// No test here waits for real time, so this only leaves room for a slow machine to render.
jest.setTimeout(20000);

const mockApi: jest.Mocked<ProjectsApi> = {
  list: jest.fn(),
  create: jest.fn(),
  get: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
};

jest.mock('./hooks/useProjects', () => ({
  useProjects: () => mockApi,
}));

jest.mock('./hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, email: 'tester@example.test' },
    isGuest: false,
    logout: jest.fn(),
  }),
}));

/** Ids of the nodes in one projectsApi.update call. */
const savedIds = (call: [number, ProjectPatch, boolean?]): string[] =>
  (call[1].state?.nodes ?? []).map((node) => node.id).sort();

/** Move the clock so far that a pending 1.5 s autosave fires. */
const waitPastAutosave = (): Promise<void> =>
  act(async () => {
    jest.advanceTimersByTime(2000);
  });

/** Open the "Demo" project through the File menu, as a user would. */
async function openDemoProject(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /file/i }));
  fireEvent.click(screen.getByRole('button', { name: /projects manager/i }));
  fireEvent.click(await screen.findByRole('button', { name: /^demo/i }));
  await screen.findByText('Saved');
}

/** Enter the INVERTER cell exactly like its "Push / Drill Down" button does. */
function drillIntoInverter(): void {
  act(() => {
    window.dispatchEvent(
      new CustomEvent('digisim:drilldown', {
        detail: { cellName: 'INVERTER', params: {}, nodeId: '101' },
      })
    );
  });
}

beforeEach(() => {
  // A test that waits in real time can pass its time limit on a slow machine, and its
  // unfinished wait then blocks rendering in every test after it.
  jest.useFakeTimers();
  jest.clearAllMocks();
  // Each test starts in a browser that holds no earlier work.
  localStorage.clear();
  localStorage.setItem('digisim_tour_completed', '1');
  const folder = { id: 7, name: 'Demo', description: '', created_at: '', updated_at: '', revision: 1 };
  mockApi.list.mockResolvedValue([folder]);
  mockApi.get.mockResolvedValue({ ...folder, state: { nodes: ROOT_NODES, edges: [] } });
  mockApi.update.mockResolvedValue(folder);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('opening a cell never autosaves the cell insides as the project', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  expect(await screen.findByText('Top Level Canvas')).toBeInTheDocument();

  await waitPastAutosave();

  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('tab close inside a cell flushes the root circuit, not the cell', async () => {
  render(<App />);
  await openDemoProject();

  // A root edit starts the autosave countdown, then the user enters a cell
  // and closes the tab before the countdown ends.
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add pmos transistor/i }));
  drillIntoInverter();
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
  });

  const flush = mockApi.update.mock.calls.find((call) => call[2] === true);
  expect(flush).toBeDefined();
  const ids = savedIds(flush as [number, ProjectPatch, boolean?]);
  expect(ids).toEqual(expect.arrayContaining(['101', '102']));
  expect(ids).toHaveLength(3);
  expect(ids.some((nodeId) => nodeId.startsWith('sub_'))).toBe(false);
});

test('without a project, a tab closed inside a cell keeps the root circuit', () => {
  render(<App />);
  drillIntoInverter();
  act(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
  const draft = JSON.parse(localStorage.getItem('digisim.draft') ?? '{}') as { nodes: DigiNode[] };
  expect(draft.nodes.map((node) => node.id)).toEqual(['1', '2', '4']);
});

test('a canvas that never goes quiet is still saved', async () => {
  jest.useFakeTimers();
  try {
    const { unmount } = render(<App />);
    await openDemoProject();
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    for (let second = 0; second < 11; second += 1) {
      fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(mockApi.update).toHaveBeenCalled();
    unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('edits inside a cell are refused with a visible message', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  await screen.findByText(/read-only cell view/i);

  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);

  // Back at the top level the root circuit is exactly what was opened.
  fireEvent.click(screen.getByRole('button', { name: /pop to parent/i }));
  expect(screen.queryByText(/read-only cell view/i)).not.toBeInTheDocument();
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('the properties editor is refused inside a cell', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  await screen.findByText(/read-only cell view/i);

  act(() => {
    window.dispatchEvent(
      new CustomEvent('digisim:open-node-properties', { detail: { nodeId: 'cell_nmos' } })
    );
  });

  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);
  expect(
    screen.queryByRole('button', { name: /close properties/i, hidden: true })
  ).not.toBeInTheDocument();
});

test('opening a project resets the cell navigation', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  await screen.findByText(/read-only cell view/i);

  await openDemoProject();
  await waitFor(() => expect(screen.queryByText(/read-only cell view/i)).not.toBeInTheDocument());
  expect(mockApi.get).toHaveBeenCalledTimes(2);
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
});

test('Clear Canvas asks before replacing an open project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  fireEvent.click(screen.getByRole('button', { name: /^clear canvas$/i }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }

  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: /^clear canvas$/i }));
  expect(screen.getByText('0 Nodes')).toBeInTheDocument();
  await waitFor(() =>
    expect(savedIds(mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1])).toEqual([]),
    { timeout: 3000 }
  );
});

test('loading an example asks before replacing an open project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  fireEvent.click(screen.getByRole('button', { name: /examples/i }));
  fireEvent.click(screen.getAllByRole('button', { name: /load into canvas/i })[0]);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
});

test('cancelling a DigiCopilot apply keeps the project and reports nothing synthesized', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  fireEvent.click(screen.getByRole('button', { name: /digicopilot/i }));
  fireEvent.click(screen.getByRole('button', { name: /^synthesize$/i }));

  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.queryByText(/synthesized/i)).not.toBeInTheDocument();
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
});

test('accepting a DigiCopilot apply replaces the project and reports it', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  await openDemoProject();

  fireEvent.click(screen.getByRole('button', { name: /digicopilot/i }));
  fireEvent.click(screen.getByRole('button', { name: /^synthesize$/i }));

  expect(screen.getByText(/synthesized cmos inverter schematic/i)).toBeInTheDocument();
  expect(screen.getByText('6 Nodes')).toBeInTheDocument();
});

/** Enter a packaged digital component whose insides hold a clickable input. */
function drillIntoDigitalComponent(): void {
  localStorage.setItem(
    'customComponents',
    JSON.stringify([
      {
        id: 'cc_buffer',
        name: 'Buffer',
        subcircuit: {
          nodes: [
            {
              id: 'cell_in',
              type: 'input',
              position: { x: 0, y: 0 },
              data: { label: 'Cell In', value: 0 },
            },
            {
              id: 'cell_nmos',
              type: 'nmos',
              position: { x: 150, y: 0 },
              data: { label: 'Cell NMOS', value: 0 },
            },
            {
              id: 'cell_out',
              type: 'output',
              position: { x: 300, y: 0 },
              data: { label: 'Cell Out', value: 0 },
            },
          ],
          edges: [],
        },
      },
    ])
  );
  act(() => {
    window.dispatchEvent(
      new CustomEvent('digisim:drilldown_digital', {
        detail: { componentId: 'cc_buffer', nodeId: '101' },
      })
    );
  });
}

test('simulation controls stay live inside a cell and are never saved', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  await screen.findByText(/read-only cell view/i);

  const toggle = screen.getByLabelText(/cell in toggle/i);
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(toggle);
  expect(screen.getByLabelText(/cell in toggle/i)).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // Structural edits in the same cell are still refused.
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);
  expect(screen.getByText('3 Nodes')).toBeInTheDocument();

  await waitPastAutosave();
  fireEvent.click(screen.getByText('Top Level Canvas'));
  expect(screen.queryByText(/read-only cell view/i)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/cell in toggle/i)).not.toBeInTheDocument();
  await waitPastAutosave();

  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('a value edited inside a cell is refused and never reaches undo', async () => {
  render(<App />);
  await openDemoProject();
  const supply = { id: 'v', type: 'vdd', position: { x: 0, y: 0 }, data: { label: 'VDD', param: 5 } };
  localStorage.setItem('customComponents', JSON.stringify([{ id: 'cc_v', name: 'Rail', subcircuit: { nodes: [supply], edges: [] } }]));
  act(() => {
    window.dispatchEvent(new CustomEvent('digisim:drilldown_digital', { detail: { componentId: 'cc_v', nodeId: '101' } }));
  });
  fireEvent.change(await screen.findByLabelText(/^voltage for/i), { target: { value: '3' } });
  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);
  fireEvent.click(screen.getByText('Top Level Canvas'));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
});

test('undo after opening a project never restores the previous canvas', async () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  await openDemoProject();
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();

  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('undo after Clear Canvas never reuses an existing node id', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  await openDemoProject();

  const addNmos = (): void => {
    fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  };
  const clearCanvas = (): void => {
    fireEvent.click(screen.getByRole('button', { name: /^clear canvas$/i }));
  };

  clearCanvas();
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  addNmos();
  addNmos();
  clearCanvas();
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  expect(screen.getByText('2 Nodes')).toBeInTheDocument();
  addNmos();
  expect(screen.getByText('3 Nodes')).toBeInTheDocument();

  await waitFor(
    () => {
      const last = mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1];
      expect(savedIds(last)).toHaveLength(3);
    },
    { timeout: 3000 }
  );
  const last = mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1];
  const ids = savedIds(last);
  expect(new Set(ids).size).toBe(ids.length);
});

test('double-clicking a transistor inside a cell shows the refusal, not the editor', async () => {
  const { container } = render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  await screen.findByText(/read-only cell view/i);

  // The symbol element owns the double-click handler and has no accessible role.
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  const symbol = container.querySelector('[data-id="cell_nmos"] .nmos-symbol');
  expect(symbol).not.toBeNull();
  fireEvent.doubleClick(symbol as Element);

  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);
  expect(
    screen.queryByRole('button', { name: /close properties/i, hidden: true })
  ).not.toBeInTheDocument();
});

/** Run DigiCopilot's "AI Routing" auto-placement, as a user would. */
function runCopilotAutoRoute(): void {
  fireEvent.click(screen.getByRole('button', { name: /digicopilot/i }));
  fireEvent.click(screen.getByRole('button', { name: /ai routing/i }));
  fireEvent.click(screen.getByRole('button', { name: /run ai auto-placement/i }));
}

test('DigiCopilot auto-routing inside a cell is refused and never replaces the project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  await screen.findByText(/read-only cell view/i);

  runCopilotAutoRoute();

  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(/edits inside a cell are not saved/i);
  expect(screen.getByText(/read-only cell view/i)).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('DigiCopilot auto-routing at the root re-arranges the project without asking', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  runCopilotAutoRoute();

  expect(confirm).not.toHaveBeenCalled();
  await waitFor(
    () => {
      const last = mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1];
      expect(last?.[1].state?.nodes?.find((node) => node.id === '102')?.position).toEqual({
        x: 320,
        y: 80,
      });
    },
    { timeout: 3000 }
  );
  const last = mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1];
  expect(savedIds(last)).toEqual(['101', '102']);
});
