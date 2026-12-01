/**
 * @file screenshot_canvas.js
 * @description Renders and measures generated DigiSim fixtures inside the browser.
 */

/** Set up a light, chrome-free canvas using the app's own symbols and wires. */
async function prepareCanvas() {
  const flow = document.querySelector('.react-flow');
  if (!flow) throw new Error('DigiSim canvas is missing');

  flow.classList.add('screenshot-canvas');
  const style = document.createElement('style');
  style.textContent = `
    .screenshot-canvas {
      position: fixed !important;
      inset: 0 !important;
      z-index: 2147483647 !important;
      background: #fff !important;
      isolation: isolate;
    }
    .screenshot-canvas :is(.react-flow__background, .react-flow__minimap, .react-flow__controls,
      .virtuoso-annotation, .port-indicator) { display: none !important; }
    .screenshot-canvas * { animation: none !important; transition: none !important; filter: none !important; }
    .screenshot-canvas .react-flow__edge-path { stroke: #202631 !important; stroke-width: 2.4; stroke-linecap: round; }
    .screenshot-canvas .virtuoso-symbol-svg { color: #202631; }
    .screenshot-canvas :is(.nmos-symbol, .pmos-symbol) { width: 46px; height: 54px; }
    .screenshot-canvas .node-gate { stroke: #202631 !important; }
    .screenshot-canvas .analog-glyph-wrapper svg { stroke: #202631; display: block; }
    .screenshot-canvas .analog-symbol { width: max-content; height: auto; }
    .screenshot-canvas .analog-symbol .react-flow__handle-left { left: 0; }
    .screenshot-canvas .analog-symbol .react-flow__handle-right { right: -6px; left: auto; }
    .screenshot-canvas .analog-symbol .react-flow__handle-top { top: 0; }
    .screenshot-canvas .node-header { color: #202631 !important; }
    .screenshot-canvas .react-flow__handle { background: #303949 !important; border-color: #303949 !important; }
  `;
  document.head.append(style);
  await document.fonts.ready;
}

/**
 * Render one fixture and read its node rectangles and handles in screenshot pixels.
 * @param state - ReactFlow nodes and edges, with fresh ids for every fixture
 * @returns Canvas dimensions and each mounted node's geometry
 */
async function measureCanvas(state) {
  const flow = document.querySelector('.screenshot-canvas');
  window.dispatchEvent(new CustomEvent('digisim:screenshot-canvas', { detail: state }));
  const deadline = performance.now() + 5000;
  let nodes;
  let ready;
  do {
    await new Promise(requestAnimationFrame);
    nodes = Array.from(flow.querySelectorAll('.react-flow__node'));
    const edges = Array.from(flow.querySelectorAll('.react-flow__edge'));
    ready = state.nodes.length === nodes.length && state.edges.length === edges.length
      && nodes.every(node => node.style.visibility !== 'hidden'
        && state.nodes.some(source => source.id === node.dataset.id))
      && edges.every(edge => state.edges.some(source => source.id === edge.dataset.testid?.replace('rf__edge-', '')))
      && edges.every(edge => edge.querySelector('.react-flow__edge-path')?.getTotalLength() > 0);
  } while (!ready && performance.now() < deadline);
  if (!ready) throw new Error('Fixture did not render. Enable REACT_APP_SCREENSHOT_CAPTURE on the dev server.');

  const canvas = flow.getBoundingClientRect();
  if (canvas.left !== 0 || canvas.top !== 0 || canvas.width !== innerWidth
      || canvas.height !== innerHeight || devicePixelRatio !== 1) {
    throw new Error('Expected a full-window canvas at device scale 1');
  }
  return {
    width: canvas.width,
    height: canvas.height,
    nodes: nodes.map(node => {
      const rect = node.getBoundingClientRect();
      const handles = Array.from(node.querySelectorAll('.react-flow__handle'), handle => {
        const bounds = handle.getBoundingClientRect();
        return {
          id: handle.dataset.handleid ?? null,
          role: handle.classList.contains('source') ? 'source' : 'target',
          x: (bounds.left + bounds.right) / 2,
          y: (bounds.top + bounds.bottom) / 2,
          bbox: [bounds.left, bounds.top, bounds.right, bounds.bottom],
        };
      });
      const bbox = [
        Math.min(rect.left, ...handles.map(handle => handle.bbox[0])),
        Math.min(rect.top, ...handles.map(handle => handle.bbox[1])),
        Math.max(rect.right, ...handles.map(handle => handle.bbox[2])),
        Math.max(rect.bottom, ...handles.map(handle => handle.bbox[3])),
      ];
      return { id: node.dataset.id, bbox, handles };
    }),
  };
}
