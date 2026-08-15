export function taskLabel(task) {
  const number = task.batch_no || `批次 ${String(task.id).slice(0, 8)}`
  return `${number} · ${task.product_model_name || task.product_model || '未填写型号'}`
}

function uniqueNodeBarcodes(task, node) {
  return new Set(
    (task?.records || [])
      .filter(record => record.node_key === node.key)
      .map(record => record.barcode)
  )
}

export function getNodeProgress(task, node) {
  if (!task || !node) return { completed: 0, percent: 0 }
  const quantity = Number(task.total_quantity) || 0
  const template = task.quality_templates?.[node.key]
  let completed

  if (template) {
    const requiredContentIds = template.items.flatMap(item => (
      (item.contents || []).map(content => content.content_id)
    )).filter(Boolean)
    const scannedBarcodes = uniqueNodeBarcodes(task, node)
    const checksByBarcode = new Map()
    for (const check of (task.quality_checks || [])) {
      if (check.node_key !== node.key) continue
      if (!checksByBarcode.has(check.barcode)) checksByBarcode.set(check.barcode, new Map())
      checksByBarcode.get(check.barcode).set(check.content_id, check.status)
    }
    completed = requiredContentIds.length
      ? [...scannedBarcodes].filter(barcode => {
          const barcodeChecks = checksByBarcode.get(barcode)
          return requiredContentIds.every(id => {
            const status = barcodeChecks?.get(id)
            return status && status !== 'uninspected'
          })
        }).length
      : 0
  } else if (node.index === 0 && (task.barcode_bindings || []).length) {
    completed = task.barcode_bindings.length
  } else {
    completed = uniqueNodeBarcodes(task, node).size
  }

  return {
    completed,
    percent: quantity ? Math.min(100, Math.round(completed / quantity * 100)) : 0
  }
}
