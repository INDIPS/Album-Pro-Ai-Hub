import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLayoutTemplateToSpread,
  autoGenerateAlbum,
  calculateEffectiveDpi,
  shuffleSpreadLayout,
  snapElementPosition,
  switchAlbumTheme,
} from './albumEngine';
import {
  buildToneCurveLut,
  computeDHashFromGray9x8,
  detectDuplicates,
  groupPhotosByMode,
  hammingDistance,
  scoreBlurFromLuminance,
} from './photoAnalysis';
import {
  canRedo,
  canUndo,
  createHistoryState,
  jumpToHistoryIndex,
  pushHistory,
  redoHistory,
  undoHistory,
} from './history';
import { createInitialStudioPhotos } from './seedData';
import { getLayoutById, getThemeById } from './themes';
import { createDefaultAdjustments, type PhotoElement } from '../types/studio';

test('autoGenerateAlbum generates balanced spreads and matches orientations', () => {
  const photos = createInitialStudioPhotos();
  const weddingTheme = getThemeById('wedding');
  const spreads = autoGenerateAlbum(photos, weddingTheme, 'Charlotte & Oliver');

  assert.ok(spreads.length >= 2, 'Should generate multiple spreads for studio shoot');
  const placedPhotoIds = spreads.flatMap((s) =>
    s.elements.filter((e) => e.type === 'photo').map((e) => e.photoId)
  );
  // Duplicates and blurry photos should be excluded automatically when clean photos exist
  assert.ok(!placedPhotoIds.includes('seed-photo-7'), 'Duplicate photo should be filtered out');
  assert.ok(!placedPhotoIds.includes('seed-photo-8'), 'Blurry photo should be filtered out');
  assert.equal(placedPhotoIds.length, 6, 'All 6 clean photos should be placed');
});

test('switchAlbumTheme restyles spreads without losing photos', () => {
  const photos = createInitialStudioPhotos();
  const weddingSpreads = autoGenerateAlbum(photos, getThemeById('wedding'));
  const royalTheme = getThemeById('royal');
  const switched = switchAlbumTheme(weddingSpreads, royalTheme);

  assert.equal(switched.length, weddingSpreads.length);
  assert.equal(switched[0].backgroundColor, royalTheme.backgroundColor);

  const originalIds = weddingSpreads.flatMap((s) =>
    s.elements.filter((e) => e.type === 'photo').map((e) => e.photoId)
  );
  const switchedIds = switched.flatMap((s) =>
    s.elements.filter((e) => e.type === 'photo').map((e) => e.photoId)
  );
  assert.deepEqual(switchedIds, originalIds);
});

test('shuffleSpreadLayout cycles layout while keeping assigned photos', () => {
  const photos = createInitialStudioPhotos();
  const theme = getThemeById('wedding');
  const spreads = autoGenerateAlbum(photos, theme);
  const first = spreads[0];
  const beforeIds = first.elements
    .filter((e): e is PhotoElement => e.type === 'photo')
    .map((e) => e.photoId);

  const shuffled = shuffleSpreadLayout(first, theme);
  assert.notEqual(shuffled.layoutId, first.layoutId);
  const afterIds = shuffled.elements
    .filter((e): e is PhotoElement => e.type === 'photo')
    .map((e) => e.photoId)
    .filter(Boolean);
  for (const id of beforeIds) {
    assert.ok(afterIds.includes(id), `Expected shuffled spread to retain photo ${id}`);
  }
});

test('calculateEffectiveDpi flags low-resolution print warnings accurately', () => {
  const photos = createInitialStudioPhotos();
  const hiRes = photos[0]; // 3840x2160
  const lowRes = photos[7]; // 960x720

  const fullElement: PhotoElement = {
    id: 'p1',
    type: 'photo',
    name: 'Test',
    x: 2,
    y: 4,
    width: 96,
    height: 92,
    rotation: 0,
    opacity: 1,
    zIndex: 1,
    locked: false,
    visible: true,
    photoId: lowRes.id,
    adjustments: createDefaultAdjustments(),
    frameStyle: 'none',
    borderWidth: 0,
    borderColor: '#fff',
    borderRadius: 0,
    shadowBlur: 0,
    shadowColor: '#000',
  };

  const lowResult = calculateEffectiveDpi(fullElement, lowRes, 28, 10);
  assert.equal(lowResult.status, 'critical');
  assert.ok(lowResult.effectiveDpi < 100);

  const hiElement: PhotoElement = { ...fullElement, width: 35, height: 60, photoId: hiRes.id };
  const hiResult = calculateEffectiveDpi(hiElement, hiRes, 28, 10);
  assert.equal(hiResult.status, 'optimal');
  assert.ok(hiResult.effectiveDpi >= 300);
});

test('snapElementPosition snaps to center spine and sibling edges', () => {
  const res = snapElementPosition(
    { x: 49.4, y: 5.4, width: 30, height: 40 },
    [],
    true,
    1.2
  );
  assert.equal(res.x, 50);
  assert.equal(res.y, 6);
  assert.ok(res.guides.length >= 2);
});

test('perceptual dHash duplicate detection and Laplacian blur scoring', () => {
  assert.equal(hammingDistance('ffff0000', 'ffff0001'), 1);

  const flatGray = new Uint8Array(16 * 16).fill(128);
  const sharpGray = new Uint8Array(16 * 16);
  for (let i = 0; i < sharpGray.length; i++) {
    sharpGray[i] = i % 2 === 0 ? 20 : 230;
  }
  const flatScore = scoreBlurFromLuminance(flatGray, 16, 16);
  const sharpScore = scoreBlurFromLuminance(sharpGray, 16, 16);
  assert.equal(flatScore, 0);
  assert.ok(sharpScore > 1000);

  const grad9x8 = new Uint8Array(72);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 9; x++) {
      grad9x8[y * 9 + x] = 255 - x * 25;
    }
  }
  assert.equal(computeDHashFromGray9x8(grad9x8), 'ffffffffffffffff');

  const photos = createInitialStudioPhotos();
  const analyzed = detectDuplicates(photos);
  assert.equal(analyzed.filter((p) => p.isDuplicate).length, 1);

  const issues = groupPhotosByMode(analyzed, 'issues');
  assert.equal(issues.length, 2, 'Should group both duplicates and blurry photos');
});

test('buildToneCurveLut respects levels black/white and curve points', () => {
  const lut = buildToneCurveLut(
    [
      { x: 0, y: 0 },
      { x: 128, y: 160 },
      { x: 255, y: 255 },
    ],
    10,
    1,
    245
  );
  assert.equal(lut[0], 0);
  assert.equal(lut[10], 0);
  assert.equal(lut[245], 255);
  assert.ok(lut[128] > 140, 'Midtone boost curve should brighten midpoint');
});

test('multi-step undo/redo history stack works deterministically', () => {
  const photos = createInitialStudioPhotos();
  const theme = getThemeById('wedding');
  const s1 = autoGenerateAlbum(photos, theme);
  const s2 = switchAlbumTheme(s1, getThemeById('royal'));
  const s3 = switchAlbumTheme(s2, getThemeById('minimalist'));

  let hist = createHistoryState(s1, 'Init');
  assert.equal(canUndo(hist), false);

  hist = pushHistory(hist, s2, 'Switch to Royal');
  hist = pushHistory(hist, s3, 'Switch to Minimalist');
  assert.equal(canUndo(hist), true);
  assert.equal(canRedo(hist), false);

  const u1 = undoHistory(hist);
  assert.equal(u1.spreads[0].backgroundColor, getThemeById('royal').backgroundColor);
  assert.equal(canRedo(u1.history), true);

  const r1 = redoHistory(u1.history);
  assert.equal(r1.spreads[0].backgroundColor, getThemeById('minimalist').backgroundColor);

  const jumped = jumpToHistoryIndex(r1.history, 0);
  assert.equal(jumped.spreads[0].backgroundColor, getThemeById('wedding').backgroundColor);
});

test('Karizma Smokey 5-Panel, Floral Wave, and Torn Botanical apply across every page or single page', () => {
  const photos = createInitialStudioPhotos();
  const baseSpreads = autoGenerateAlbum(photos, getThemeById('wedding'), 'Suraj & Rupali');
  assert.ok(baseSpreads.length >= 2);

  // 1. Apply Grand Karizma Wedding Mix to EVERY page
  const mixTheme = getThemeById('indian-wedding-mix');
  const allPages = switchAlbumTheme(baseSpreads, mixTheme, {
    allPhotos: photos,
    albumTitle: 'Suraj & Rupali',
  });
  assert.equal(allPages[0].layoutId, 'karizma-smokey-crown');
  assert.equal(allPages[0].backgroundPattern, 'cinematic-smoke');
  const crownPhotos = allPages[0].elements.filter((e): e is PhotoElement => e.type === 'photo');
  assert.equal(crownPhotos.length, 6, 'Smokey 5-Panel has 5 back panels + 1 center hero cutout');
  assert.equal(crownPhotos[0].adjustments.maskShape, 'tall-pill');
  assert.equal(crownPhotos[5].adjustments.maskShape, 'halo-cutout');
  assert.ok((crownPhotos[5].glowIntensity ?? 0) > 50);

  // Second spread gets Floral Wave Split with couple calligraphy
  assert.equal(allPages[1].layoutId, 'floral-wave-split');
  assert.equal(allPages[1].backgroundPattern, 'floral-blush');
  const wavePhoto = allPages[1].elements.find((e): e is PhotoElement => e.type === 'photo');
  assert.equal(wavePhoto?.adjustments.maskShape, 'wave-left');

  // 2. Apply Torn Edge Botanical to ONLY spread 1 (single-page override)
  const tornTheme = getThemeById('botanical-torn');
  const singlePageOnly = switchAlbumTheme(allPages, tornTheme, {
    allPhotos: photos,
    albumTitle: 'Sanjay & Samantha',
    targetSpreadId: allPages[0].id,
  });
  assert.equal(singlePageOnly[0].backgroundPattern, 'botanical-torn');
  assert.equal(singlePageOnly[0].layoutId, 'botanical-torn-story');
  // Spread 2 remains untouched Floral Wave
  assert.equal(singlePageOnly[1].backgroundPattern, 'floral-blush');

  // 3. Direct layout template application preserves existing photo slot assignment
  const customSpread = applyLayoutTemplateToSpread(
    baseSpreads[0],
    getLayoutById('botanical-torn-story'),
    tornTheme,
    photos,
    'Sanjay & Samantha'
  );
  const tornPhoto = customSpread.elements.find((e): e is PhotoElement => e.type === 'photo');
  assert.equal(tornPhoto?.adjustments.maskShape, 'torn-left');
  assert.ok(customSpread.elements.some((e) => e.type === 'text' && e.text.includes('Sanjay')));
});

