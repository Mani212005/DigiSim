/**
 * @file rules.test.ts
 * @description Guards the look: colours live in the theme, icons are drawn and never typed, a live 1
 * keeps its colour to itself, and all text is readable. Files from before the new look are listed;
 * a file leaves the list when it is brought over, and the list may never grow.
 */

import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesIn(path) : [relative(SRC, path)];
  });
}

const files = filesIn(SRC).filter((file) => /\.(css|tsx?)$/.test(file) && !/\.test\.tsx?$/.test(file));
const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** These hold the colours everything else names. Colours in logic/ are image data, not looks. */
const COLOUR_SOURCES = ['ui/theme.css', 'ui/parts/RealPart.tsx'];
const RAW_COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i;
const TYPED_ICON = /[\u2190-\u21ff\u2300-\u23ff\u2500-\u27bf\u2b00-\u2bff]|[\ud83c-\ud83e][\udc00-\udfff]/;

/** Files from before the new look. Remove a file when it is brought over; never add one. */
const OLD_COLOURS = [
  'App.css',
  'App.tsx',
  'components/ComponentLibraryPanel.css',
  'components/ElementDialog.css',
  'components/ElementSymbol.css',
  'components/InspectorPanel.css',
  'components/InventoryModal.css',
  'components/LoginPage.css',
  'components/NetlistImportDialog.css',
  'components/NetlistPanel.css',
  'components/NetlistPanel.tsx',
  'components/PhotoToSchematicModal.css',
  'components/PhotoToSchematicModal.tsx',
  'components/ProjectsModal.css',
  'components/SampleImages.css',
  'components/SelectionToolbar.css',
  'components/Sidebar.css',
  'components/TerminalPanel.css',
  'components/canvas/FalstadFlowOverlay.tsx',
  'components/canvas/InteractiveProbeTooltip.css',
  'components/canvas/InteractiveProbeTooltip.tsx',
  'components/canvas/Pcb3DViewer.css',
  'components/canvas/Pcb3DViewer.tsx',
  'components/canvas/wiring.css',
  'components/hud/CircuitHealthBar.css',
  'components/hud/ComponentPropertiesModal.css',
  'components/hud/DigiCopilotPanel.css',
  'components/hud/HotkeyCheatsheetModal.css',
  'components/nodes/MosfetNode.css',
  'components/onboarding/InteractiveTourModal.css',
  'components/onboarding/InteractiveTourModal.tsx',
  'components/palette/CommandPaletteModal.css',
  'components/showcase/CircuitGalleryModal.css',
  'components/showcase/CircuitGalleryModal.tsx',
  'components/showcase/sampleCircuitsData.ts',
  'hooks/useCanvasView.ts',
  'index.css',
];
const OLD_ICONS = [
  'App.tsx',
  'components/InspectorPanel.tsx',
  'components/InventoryModal.tsx',
  'components/NetlistImportDialog.tsx',
  'components/NetlistPanel.tsx',
  'components/PhotoToSchematicModal.tsx',
  'components/ProjectsModal.tsx',
  'components/Sidebar.tsx',
  'components/TerminalPanel.tsx',
  'components/canvas/InteractiveProbeTooltip.tsx',
  'components/canvas/Pcb3DViewer.tsx',
  'components/hud/CircuitHealthBar.tsx',
  'components/hud/ComponentPropertiesModal.tsx',
  'components/hud/DigiCopilotPanel.tsx',
  'components/hud/HotkeyCheatsheetModal.tsx',
  'components/nodes/SubcktNode.tsx',
  'components/onboarding/InteractiveTourModal.tsx',
  'components/palette/CommandPaletteModal.tsx',
  'components/showcase/CircuitGalleryModal.tsx',
  'nodes/AnalogShell.tsx',
  'nodes/HardwareNode.tsx',
];

test('colours are named in the theme, not written in place', () => {
  const found = files.filter((file) => !COLOUR_SOURCES.includes(file) && !file.startsWith('logic/') && RAW_COLOUR.test(withoutComments(read(file))));
  expect(found.sort()).toEqual(OLD_COLOURS);
});

test('no emoji or symbol character stands in for an icon', () => {
  const found = files.filter((file) => file.endsWith('.tsx') && TYPED_ICON.test(withoutComments(read(file))));
  expect(found.sort()).toEqual(OLD_ICONS);
});

const theme = read('ui/theme.css');
const block = (selector: string): Record<string, string> => {
  const body = theme.slice(theme.indexOf(`${selector} {`)).split('\n}')[0];
  return Object.fromEntries(Array.from(body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/gi), ([, name, value]) => [name, value.toLowerCase()]));
};
const light = block(':root');
const themes: [string, Record<string, string>][] = [
  ['light', light],
  ['dark', { ...light, ...block(":root[data-theme='dark']") }],
];

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (one: string, two: string): number => {
  const [dark, bright] = [luminance(one), luminance(two)].sort((a, b) => a - b);
  return (bright + 0.05) / (dark + 0.05);
};

test.each(themes)('in %s, the colour of a live 1 belongs to nothing else', (_, colours) => {
  const same = Object.keys(colours).filter((name) => !name.startsWith('--signal-high') && colours[name] === colours['--signal-high']);
  expect(same).toEqual([]);
});

test.each(themes)('in %s, text is readable on every surface it is used on', (_, colours) => {
  const onSurfaces = ['--text-strong', '--text-body', '--signal-high-text', '--problem-text']
    .flatMap((text) => ['--surface-canvas', '--surface-raised', '--surface-control'].map((surface) => [text, surface]));
  const pairs = [...onSurfaces, ['--text-quiet', '--surface-canvas'], ['--text-quiet', '--surface-raised'], ['--action-text', '--action'], ['--signal-high-on', '--signal-high'], ['--bar-text', '--bar-hover'], ['--bar-text-quiet', '--bar']];
  const weak = pairs.filter(([text, surface]) => contrast(colours[text], colours[surface]) < 4.5);
  expect(weak).toEqual([]);
});
