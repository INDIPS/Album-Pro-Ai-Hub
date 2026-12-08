import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeCanvas, readPsd, writePsd } from 'ag-psd';
import {
  buildPsdDocumentSpec,
  generatePhotoshopBridgeScript,
  generatePhotoshopExtendScript,
  mapBlendModeToPsd,
} from './psdEngine';
import { createDefaultProject } from './seedData';

initializeCanvas(
  () => {
    throw new Error('Canvas not expected when useImageData is true');
  },
  (width: number, height: number) =>
    ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }) as ImageData
);

test('mapBlendModeToPsd maps canvas composite modes to Photoshop blend modes', () => {
  assert.equal(mapBlendModeToPsd('source-over'), 'normal');
  assert.equal(mapBlendModeToPsd('multiply'), 'multiply');
  assert.equal(mapBlendModeToPsd('soft-light'), 'soft light');
  assert.equal(mapBlendModeToPsd('luminosity'), 'luminosity');
});

test('buildPsdDocumentSpec preserves spread layers, positions, and 300 DPI sizing', () => {
  const project = createDefaultProject();
  const spread = project.spreads[0];
  const spec = buildPsdDocumentSpec(spread, {
    dpi: 300,
    spreadWidthInches: 28,
    spreadHeightInches: 10,
    maxPixelWidth: 2800,
  });

  assert.equal(spec.dpi, 300);
  assert.equal(spec.widthPx, 2800);
  assert.equal(spec.heightPx, 1000);
  // Background layer + all elements on spread
  assert.equal(spec.layers.length, 1 + spread.elements.length);
  assert.equal(spec.layers[0].type, 'background');
  assert.equal(spec.layers[1].type, 'photo');
});

test('ag-psd binary PSD round-trip encodes valid 8BPS header, layers, and 300 DPI metadata', () => {
  const width = 16;
  const height = 8;
  const bgPixels = new Uint8ClampedArray(width * height * 4).fill(240);
  const photoPixels = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) {
    photoPixels[i * 4] = 212;
    photoPixels[i * 4 + 1] = 163;
    photoPixels[i * 4 + 2] = 89;
    photoPixels[i * 4 + 3] = 255;
  }

  const arrayBuffer = writePsd({
    width,
    height,
    imageData: { width, height, data: bgPixels },
    children: [
      {
        name: 'Spread Paper',
        left: 0,
        top: 0,
        imageData: { width, height, data: bgPixels },
      },
      {
        name: 'Bridal Portrait Layer',
        left: 2,
        top: 0,
        imageData: { width: 8, height: 8, data: photoPixels },
        opacity: 0.95,
        blendMode: 'normal',
      },
    ],
    imageResources: {
      resolutionInfo: {
        horizontalResolution: 300,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: 300,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
  });

  // Verify Adobe Photoshop 8BPS magic signature
  const header = new TextDecoder().decode(new Uint8Array(arrayBuffer, 0, 4));
  assert.equal(header, '8BPS');

  // Parse back with readPsd
  const parsed = readPsd(arrayBuffer, { useImageData: true });
  assert.equal(parsed.width, width);
  assert.equal(parsed.height, height);
  assert.equal(parsed.children?.length, 2);
  assert.equal(parsed.children?.[0].name, 'Spread Paper');
  assert.equal(parsed.children?.[1].name, 'Bridal Portrait Layer');
  assert.equal(parsed.imageResources?.resolutionInfo?.horizontalResolution, 300);
});

test('bridge script generators embed server URL, project ID, Windows/Linux launch logic, and ExtendScript target', () => {
  const bridge = generatePhotoshopBridgeScript('https://studio.example.com', 'proj-42');
  assert.ok(bridge.includes('https://studio.example.com'));
  assert.ok(bridge.includes('proj-42'));
  assert.ok(bridge.includes('/api/photoshop/pending/'));
  // Windows support
  assert.ok(bridge.includes('findWindowsPhotoshopExe'));
  assert.ok(bridge.includes('Photoshop.exe'));
  assert.ok(bridge.includes("process.platform === 'win32'"));
  // Linux support
  assert.ok(bridge.includes('xdg-open'));
  assert.ok(bridge.includes("'gimp'"));
  assert.ok(bridge.includes("'krita'"));
  // Cross-platform atomic save watching & lock retry
  assert.ok(bridge.includes('readFileWithRetry'));
  assert.ok(bridge.includes('fs.watch(WORK_DIR'));

  const jsx = generatePhotoshopExtendScript('Charlotte & Oliver');
  assert.ok(jsx.includes('#target photoshop'));
  assert.ok(jsx.includes('Charlotte & Oliver'));
  assert.ok(jsx.includes('doc.path.fsName'));
});
