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
import { findElement, readLibrary } from './logic/library/personalLibrary';
import type { CustomComponentDefinition, DigiNode, ProjectPatch, ProjectsApi } from './types';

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
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
  fireEvent.click(await screen.findByRole('button', { name: /^demo/i }));
  await screen.findByText('Saved');
}

/** Pick an action from the command bar, as a user would. */
function runCommand(name: string): void {
  fireEvent.focus(screen.getByRole('combobox', { name: 'Add a part or run a command' }));
  fireEvent.click(screen.getByRole('option', { name }));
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
  expect(await screen.findByText('Main circuit')).toBeInTheDocument();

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
  await screen.findByText(/ready-made cell: you can look/i);

  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);

  // Back at the top level the root circuit is exactly what was opened.
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.queryByText(/ready-made cell: you can look/i)).not.toBeInTheDocument();
  expect(screen.getByText('2 parts')).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('the properties editor is refused inside a cell', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  await screen.findByText(/ready-made cell: you can look/i);

  act(() => {
    window.dispatchEvent(
      new CustomEvent('digisim:open-node-properties', { detail: { nodeId: 'mn1' } })
    );
  });

  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);
  expect(
    screen.queryByRole('button', { name: /close properties/i, hidden: true })
  ).not.toBeInTheDocument();
});

test('opening a project resets the cell navigation', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  await screen.findByText(/ready-made cell: you can look/i);

  await openDemoProject();
  await waitFor(() => expect(screen.queryByText(/ready-made cell: you can look/i)).not.toBeInTheDocument());
  expect(mockApi.get).toHaveBeenCalledTimes(2);
  expect(screen.getByText('2 parts')).toBeInTheDocument();
});

test('Clear Canvas asks before replacing an open project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  fireEvent.click(screen.getByRole('button', { name: /^clear canvas$/i }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.getByText('2 parts')).toBeInTheDocument();
  await waitPastAutosave();
  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }

  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: /^clear canvas$/i }));
  expect(screen.getByText('0 parts')).toBeInTheDocument();
  await waitFor(() =>
    expect(savedIds(mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1])).toEqual([]),
    { timeout: 3000 }
  );
});

test('loading an example asks before replacing an open project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  runCommand('Examples');
  fireEvent.click(screen.getAllByRole('button', { name: /load into canvas/i })[0]);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.getByText('2 parts')).toBeInTheDocument();
});

test('cancelling a DigiCopilot apply keeps the project and reports nothing synthesized', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await openDemoProject();

  runCommand('DigiCopilot');
  fireEvent.click(screen.getByRole('button', { name: /^synthesize$/i }));

  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('project "Demo"'));
  expect(screen.queryByText(/synthesized/i)).not.toBeInTheDocument();
  expect(screen.getByText('2 parts')).toBeInTheDocument();
});

test('accepting a DigiCopilot apply replaces the project and reports it', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  await openDemoProject();

  runCommand('DigiCopilot');
  fireEvent.click(screen.getByRole('button', { name: /^synthesize$/i }));

  expect(screen.getByText(/synthesized cmos inverter schematic/i)).toBeInTheDocument();
  expect(screen.getByText('6 parts')).toBeInTheDocument();
});

/** Look inside an element, as a double-click on it does. */
const drillInto = (componentId: string): void => {
  act(() => {
    window.dispatchEvent(new CustomEvent('digisim:drilldown_digital', { detail: { componentId } }));
  });
};

/** Enter a ready-made cell whose insides hold a clickable input. */
const drillIntoDigitalComponent = (): void => drillInto('std-not');

test('simulation controls stay live inside a cell and are never saved', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  await screen.findByText(/ready-made cell: you can look/i);

  const toggle = screen.getByLabelText('in toggle');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(toggle);
  expect(screen.getByLabelText('in toggle')).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // Structural edits in the same cell are still refused.
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);
  expect(screen.getByText('6 parts')).toBeInTheDocument();

  await waitPastAutosave();
  fireEvent.click(screen.getByText('Main circuit'));
  expect(screen.queryByText(/ready-made cell: you can look/i)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('in toggle')).not.toBeInTheDocument();
  await waitPastAutosave();

  for (const call of mockApi.update.mock.calls) {
    expect(savedIds(call)).toEqual(['101', '102']);
  }
});

test('a value edited inside a cell is refused and never reaches undo', async () => {
  render(<App />);
  await openDemoProject();
  drillIntoDigitalComponent();
  fireEvent.change(await screen.findByLabelText(/^voltage for/i), { target: { value: '3' } });
  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);
  fireEvent.click(screen.getByText('Main circuit'));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  expect(screen.getByText('2 parts')).toBeInTheDocument();
});

test('undo after opening a project never restores the previous canvas', async () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
  await openDemoProject();
  expect(screen.getByText('2 parts')).toBeInTheDocument();

  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  expect(screen.getByText('2 parts')).toBeInTheDocument();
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
  expect(screen.getByText('2 parts')).toBeInTheDocument();
  addNmos();
  expect(screen.getByText('3 parts')).toBeInTheDocument();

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
  await screen.findByText(/ready-made cell: you can look/i);

  // The symbol element owns the double-click handler and has no accessible role.
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  const symbol = container.querySelector('[data-id="mn1"] .nmos-symbol');
  expect(symbol).not.toBeNull();
  fireEvent.doubleClick(symbol as Element);

  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);
  expect(
    screen.queryByRole('button', { name: /close properties/i, hidden: true })
  ).not.toBeInTheDocument();
});

/** Run DigiCopilot's "AI Routing" auto-placement, as a user would. */
function runCopilotAutoRoute(): void {
  runCommand('DigiCopilot');
  fireEvent.click(screen.getByRole('button', { name: /ai routing/i }));
  fireEvent.click(screen.getByRole('button', { name: /run ai auto-placement/i }));
}

test('DigiCopilot auto-routing inside a cell is refused and never replaces the project', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<App />);
  await openDemoProject();
  drillIntoInverter();
  await screen.findByText(/ready-made cell: you can look/i);

  runCopilotAutoRoute();

  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(/ready-made cell cannot be changed/i);
  expect(screen.getByText(/ready-made cell: you can look/i)).toBeInTheDocument();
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

describe("the user's own elements", () => {
  const OWN: CustomComponentDefinition = {
    id: 'own',
    name: 'Mine',
    category: 'My Library',
    pins: [
      { id: 'a', label: 'A', type: 'INPUT', side: 'LEFT' },
      { id: 'y', label: 'Y', type: 'OUTPUT', side: 'RIGHT' },
    ],
    subcircuit: {
      nodes: [
        { id: 'a', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A', value: 0 } },
        { id: 'g', type: 'notGate', position: { x: 100, y: 0 }, data: { label: 'G', value: 0 } },
        { id: 'y', type: 'output', position: { x: 200, y: 0 }, data: { label: 'Y', value: 0 } },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'g', targetHandle: 'a' },
        { id: 'e2', source: 'g', target: 'y' },
      ],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const PLACED: DigiNode = { id: '103', type: 'customComponent', position: { x: 0, y: 200 }, data: { label: 'Mine', value: {}, subcircuitRef: 'own' } };
  const lastSaved = (): ProjectPatch['state'] => mockApi.update.mock.calls[mockApi.update.mock.calls.length - 1]?.[1].state;

  /** Open the project with the element in it, in a browser that has never seen the element. */
  const openWithElement = async (): Promise<void> => {
    const folder = { id: 7, name: 'Demo', description: '', created_at: '', updated_at: '', revision: 1 };
    mockApi.get.mockResolvedValue({ ...folder, state: { nodes: [...ROOT_NODES, PLACED], edges: [], elements: [OWN] } });
    render(<App />);
    await openDemoProject();
  };

  test('come along with a project, and are changed for every copy from the inside', async () => {
    await openWithElement();
    expect(readLibrary().map(({ name }) => name)).toEqual(['Mine']);

    drillInto('own');
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('3 parts')).toBeInTheDocument();
    expect(findElement('own')?.subcircuit.nodes).toHaveLength(4);

    await waitPastAutosave();
    expect(lastSaved()?.nodes.map(({ id }) => id)).toEqual(['101', '102', '103']);
    expect(lastSaved()?.elements?.[0].subcircuit.nodes).toHaveLength(4);
  });

  test('undo inside one stays inside, and outside it is as before', async () => {
    await openWithElement();
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
    drillInto('own');
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getByText('3 parts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add pmos transistor/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Main circuit' }));
    expect(screen.getByText('4 parts')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getByText('3 parts')).toBeInTheDocument();
    expect(findElement('own')?.subcircuit.nodes).toHaveLength(4);
  });

  test('cannot be put inside themselves', async () => {
    await openWithElement();
    drillInto('own');
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    fireEvent.click(screen.getByText('My Library'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Mine' }));
    expect(screen.getByRole('alert')).toHaveTextContent('An element cannot contain itself.');
    expect(screen.getByText('3 parts')).toBeInTheDocument();
  });

  test('changes are kept when the tab closes while one is open', async () => {
    await openWithElement();
    drillInto('own');
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(findElement('own')?.subcircuit.nodes).toHaveLength(4);
    expect(lastSaved()?.elements?.[0].subcircuit.nodes).toHaveLength(4);
  });
});

test('solving a circuit is not an edit, so opening a project saves nothing', async () => {
  const folder = { id: 7, name: 'Demo', description: '', created_at: '', updated_at: '', revision: 1 };
  const part = (id: string, type: string): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0 } });
  const edges = [{ id: 'e', source: '201', target: '202', targetHandle: 'a' }];
  mockApi.get.mockResolvedValue({ ...folder, state: { nodes: [part('201', 'input'), part('202', 'notGate')], edges } });
  render(<App />);
  await openDemoProject();
  await waitPastAutosave();
  expect(mockApi.update).not.toHaveBeenCalled();
});

test('a running clock is not an edit: it saves nothing and makes no undo step', async () => {
  const folder = { id: 7, name: 'Demo', description: '', created_at: '', updated_at: '', revision: 1 };
  const clock: DigiNode = { id: '201', type: 'clockSource', position: { x: 0, y: 0 }, data: { label: 'Clock', value: 0, param: 10 } };
  mockApi.get.mockResolvedValue({ ...folder, state: { nodes: [clock], edges: [] } });
  render(<App />);
  await openDemoProject();
  expect(screen.getByTestId('health-clock-speed')).toHaveTextContent('10 MHz clock at 1 cycle per second');
  for (let half = 0; half < 40; half += 1) {
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
  }
  expect(mockApi.update).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /undo/i })).toBeDisabled();
});
