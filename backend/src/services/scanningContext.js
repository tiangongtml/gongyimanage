const db = require('../db');

const BARCODE_LENGTH = 17;

function parseJson(value, fallback) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function sortNodesByEdges(rawNodes, edges) {
  if (!rawNodes || !rawNodes.length) return [];
  if (!edges || !edges.length) return rawNodes;

  const nodeMap = new Map();
  const inDegree = new Map();
  const nextNodes = new Map();

  for (const node of rawNodes) {
    const id = String(node.id || '');
    if (!id) continue;
    nodeMap.set(id, node);
    inDegree.set(id, 0);
    nextNodes.set(id, []);
  }

  for (const edge of edges) {
    const source = String(edge?.source || '');
    const target = String(edge?.target || '');
    if (nodeMap.has(source) && nodeMap.has(target)) {
      nextNodes.get(source).push(target);
      inDegree.set(target, (inDegree.get(target) || 0) + 1);
    }
  }

  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(nodeMap.get(id));
    }
  }

  queue.sort((a, b) => {
    const ax = Number.isFinite(a.position?.x) ? a.position.x : 0;
    const bx = Number.isFinite(b.position?.x) ? b.position.x : 0;
    return ax - bx;
  });

  const ordered = [];
  const visited = new Set();

  while (queue.length > 0) {
    const curr = queue.shift();
    const currId = String(curr.id);
    if (visited.has(currId)) continue;
    visited.add(currId);
    ordered.push(curr);

    const targets = nextNodes.get(currId) || [];
    for (const targetId of targets) {
      const currentDeg = (inDegree.get(targetId) || 1) - 1;
      inDegree.set(targetId, currentDeg);
      if (currentDeg <= 0 && !visited.has(targetId)) {
        queue.push(nodeMap.get(targetId));
      }
    }
  }

  for (const node of rawNodes) {
    const id = String(node.id);
    if (!visited.has(id)) {
      visited.add(id);
      ordered.push(node);
    }
  }

  return ordered;
}

function normalizedNodes(flowJson) {
  const flow = parseJson(flowJson, { nodes: [], edges: [] });
  const rawNodes = (Array.isArray(flow.nodes) ? flow.nodes : [])
    .filter(node => String(node?.data?.label || '').trim());

  const edges = Array.isArray(flow.edges) ? flow.edges : [];
  const orderedNodes = sortNodesByEdges(rawNodes, edges);

  return orderedNodes.map((node, index) => ({
    key: String(node.id || `node-${index}`),
    name: String(node.data.label).trim(),
    type: node.type || 'rect',
    custom_fields: Array.isArray(node.data.customFields) ? node.data.customFields : [],
    index,
    is_first: index === 0,
    allows_photo: index !== 0
  }));
}

async function getTask(batchId, client = db) {
  const result = await client.query(
    `SELECT pb.*, p.model AS product_model_name, p.project_number, p.project_code,
            cf.name AS craft_flow_name, cf.flow_json,
            cf.updated_at AS craft_flow_updated_at
       FROM production_batches pb
       LEFT JOIN products p ON p.id=pb.product_id
       LEFT JOIN craft_flows cf ON cf.id=pb.craft_flow_id
      WHERE pb.id=$1`,
    [batchId]
  );
  return result.rows[0];
}

function selectQualityTemplates(nodes, inspections, productModel) {
  const templates = {};
  const model = String(productModel || '').trim().toLowerCase();
  for (const node of nodes) {
    const matches = inspections.filter(row => (
      String(row.inspection_process || '').trim().toLowerCase() === node.name.toLowerCase()
    ));
    const selected = matches.find(row => String(row.product_spec || '').trim().toLowerCase() === model)
      || matches.find(row => !String(row.product_spec || '').trim())
      || matches[0];
    if (!selected) continue;
    const items = parseJson(selected.normalized_items || selected.inspection_items, [])
      .map((item, index) => ({
        item_id: item?.item_id || null,
        key: String(item?.scan_key || item?.item_id || `${index}:${String(item?.item_name || '').trim()}`),
        name: String(item?.item_name || '').trim(),
        contents: (Array.isArray(item?.contents) ? item.contents : [])
          .map(content => ({
            content_id: content?.content_id || null,
            content: String(content?.content || '').trim()
          }))
          .filter(content => content.content_id && content.content)
      }))
      .filter(item => item.item_id && item.name);
    if (items.length) templates[node.key] = { source_id: selected.id, items };
  }
  return templates;
}

async function getTaskContext(batchId, client = db) {
  const task = await getTask(batchId, client);
  if (!task) return null;
  const nodes = normalizedNodes(task.flow_json);
  const processNames = [...new Set(nodes.map(node => node.name.toLowerCase()))];
  let inspections = [];
  if (processNames.length) {
    const result = await client.query(
      `SELECT quality_inspections.*,
              COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'item_id', item_row.id,
                    'scan_key', item_row.scan_key,
                    'item_name', item_row.item_name,
                    'contents', COALESCE((
                      SELECT jsonb_agg(
                        jsonb_build_object('content_id', content_row.id, 'content', content_row.content)
                        ORDER BY content_row.sort_order, content_row.created_at
                      )
                      FROM quality_inspection_contents content_row
                      WHERE content_row.item_id = item_row.id
                    ), '[]'::jsonb)
                  ) ORDER BY item_row.sort_order, item_row.created_at
                )
                FROM quality_inspection_items item_row
                WHERE item_row.inspection_id = quality_inspections.id
              ), '[]'::jsonb) AS normalized_items
         FROM quality_inspections
        WHERE LOWER(TRIM(inspection_process)) = ANY($1::text[])
        ORDER BY created_at DESC`,
      [processNames]
    );
    inspections = result.rows;
  }
  return {
    task,
    nodes,
    quality_templates: selectQualityTemplates(
      nodes,
      inspections,
      task.product_model_name || task.product_model
    )
  };
}

function validateBarcode(value) {
  const barcode = String(value || '').trim();
  if (barcode.length !== BARCODE_LENGTH) {
    const error = new Error(`一维码必须为 ${BARCODE_LENGTH} 位`);
    error.status = 400;
    throw error;
  }
  return barcode;
}

function validateNode(context, nodeKey) {
  const node = context.nodes.find(item => item.key === String(nodeKey));
  if (!node) {
    const error = new Error('工艺节点不存在或流程已变更，请刷新页面');
    error.status = 400;
    throw error;
  }
  return { node, template: context.quality_templates[node.key] || null };
}

module.exports = {
  BARCODE_LENGTH,
  getTaskContext,
  normalizedNodes,
  validateBarcode,
  validateNode
};
