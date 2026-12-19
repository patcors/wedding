import test from 'node:test';
import assert from 'node:assert/strict';
import { riverGum, tussock, fern } from '../src/components/garden/valleyModels.ts';

test('the gums, fronds and river grasses have depth, anchored bases and flexible tips', () => {
  for (const geometry of [riverGum(false).leaves, riverGum(true).leaves, riverGum(true, true).leaves, fern(), tussock(false), tussock(true)]) {
    const { position, flex, normal, color } = geometry.attributes;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    assert.ok(max.x - min.x > 1 && max.y - min.y > .5 && max.z - min.z > 1);
    for (const attribute of [flex, normal, color]) {
      assert.equal(attribute.count, position.count);
      assert.ok(attribute.array.every(Number.isFinite));
    }
    assert.ok(geometry.index.array.every(index => index < position.count));
    assert.ok(flex.array.some((v, i) => i % 2 === 0 && v === 0));
    assert.ok(flex.array.some((v, i) => i % 2 === 0 && v > .1));
    geometry.dispose();
  }
});

test('the same gum grows back in the same place when the viewport changes', () => {
  const a = riverGum(true), b = riverGum(true);
  for (const part of ['wood', 'leaves']) {
    assert.deepEqual(a[part].attributes.position.array, b[part].attributes.position.array);
    a[part].dispose();
    b[part].dispose();
  }
});
