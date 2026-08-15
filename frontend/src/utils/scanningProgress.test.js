import test from 'node:test'
import assert from 'node:assert/strict'
import { getNodeProgress } from './scanningProgress.js'

test('质量节点仅在全部检验内容都有明确结论后计为完成', () => {
  const node = { key: 'quality-node', index: 1 }
  const task = {
    total_quantity: 2,
    records: [
      { node_key: node.key, barcode: 'A' },
      { node_key: node.key, barcode: 'B' }
    ],
    quality_templates: {
      [node.key]: {
        items: [{ contents: [{ content_id: 'c1' }, { content_id: 'c2' }] }]
      }
    },
    quality_checks: [
      { node_key: node.key, barcode: 'A', content_id: 'c1', status: 'qualified' },
      { node_key: node.key, barcode: 'A', content_id: 'c2', status: 'concession' },
      { node_key: node.key, barcode: 'B', content_id: 'c1', status: 'unqualified' },
      { node_key: node.key, barcode: 'B', content_id: 'c2', status: 'uninspected' }
    ]
  }

  assert.deepEqual(getNodeProgress(task, node), { completed: 1, percent: 50 })
})

test('首工序优先使用产品条码绑定数量计算进度', () => {
  const node = { key: 'first-node', index: 0 }
  const task = {
    total_quantity: 4,
    records: [],
    quality_templates: {},
    barcode_bindings: [{ barcode: 'A' }, { barcode: 'B' }]
  }

  assert.deepEqual(getNodeProgress(task, node), { completed: 2, percent: 50 })
})
