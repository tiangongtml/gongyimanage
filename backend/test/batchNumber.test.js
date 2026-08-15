const test = require('node:test');
const assert = require('node:assert/strict');
const { nextBatchNo } = require('../src/services/batchNumber');

test('当天首个生产批次使用年月日作为批次号', () => {
  assert.equal(nextBatchNo('20260806', []), '20260806');
});

test('同一天的后续批次从 02 开始顺延', () => {
  assert.equal(nextBatchNo('20260806', ['20260806']), '2026080602');
  assert.equal(nextBatchNo('20260806', ['20260806', '2026080602']), '2026080603');
});

test('生成批次号不会因已删除或无关批次而产生重复', () => {
  assert.equal(
    nextBatchNo('20260806', ['20260805', '2026080602', '自定义批次']),
    '2026080603'
  );
});
