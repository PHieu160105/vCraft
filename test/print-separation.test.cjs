const { test } = require('node:test');
const assert = require('node:assert/strict');
const modulePath = '../frontend/src/trace-media/print-separation.mjs';

test('print masks retain every visible source pixel in one ink family without changing the image', async () => {
  const { separatePrintPixels } = await import(modulePath);
  const image = new Uint8ClampedArray([
    240, 231, 213, 255, 220, 175, 60, 255, 170, 65, 38, 255,
    60, 120, 57, 255, 35, 29, 24, 255, 255, 0, 0, 0,
    160, 30, 40, 255, 32, 92, 50, 255, 31, 31, 31, 128,
  ]);
  const original = image.slice(), result = separatePrintPixels(image, 9, 1);
  assert.deepEqual(image, original);
  assert.deepEqual([...result.assignment], [0, 1, 2, 3, 4, 0, 2, 3, 4]);
  assert.equal(result.counts.reduce((sum, n) => sum + n, 0), 8);
  assert.equal(result.stages.length, 5);
  const masks = Array.from({ length: 5 }, () => new Uint8ClampedArray(image.length));
  for (let pixel = 0; pixel < result.assignment.length; pixel++) for (let channel = 0; channel < 4; channel++) masks[result.assignment[pixel]][pixel * 4 + channel] = image[pixel * 4 + channel];
  for (let i = 0; i < image.length; i++) assert.equal(masks.reduce((sum, mask) => sum + mask[i], 0), original[i], 'Reconstruction keeps original RGBA');
});

test('cumulative ink passes begin blank and finish complete, including monochrome paintings', async () => {
  const { separatePrintPixels, inkPassOpacity } = await import(modulePath);
  assert.deepEqual([1, 2, 3, 4].map(pass => inkPassOpacity(0, pass, 5)), [0, 0, 0, 0]);
  assert.deepEqual([1, 2, 3, 4].map(pass => inkPassOpacity(25, pass, 5)), [1, 0, 0, 0]);
  assert.deepEqual([1, 2, 3, 4].map(pass => inkPassOpacity(50, pass, 5)), [1, 1, 0, 0]);
  assert.deepEqual([1, 2, 3, 4].map(pass => inkPassOpacity(100, pass, 5)), [1, 1, 1, 1]);
  const mono = separatePrintPixels(new Uint8ClampedArray([245, 240, 225, 255, 30, 30, 30, 255]), 2, 1);
  assert.deepEqual(mono.stages.map(stage => stage.id), ['paper', 'ink']);
  assert.equal(inkPassOpacity(50, 1, mono.stages.length), .5);
  assert.throws(() => separatePrintPixels(new Uint8ClampedArray(4), -1, -1));
  assert.throws(() => separatePrintPixels(new Uint8ClampedArray(4), 0, 1));
  assert.throws(() => separatePrintPixels(new Uint8ClampedArray(4), 2, 1));
});
