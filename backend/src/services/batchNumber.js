function nextBatchNo(prefix, batchNumbers = []) {
  const normalizedPrefix = String(prefix || '').trim();
  if (!/^\d{6}$/.test(normalizedPrefix)) {
    throw new Error('批次日期前缀必须是 YYMMDD 格式');
  }

  let highestSequence = 0;
  for (const value of batchNumbers) {
    const batchNo = String(value || '').trim();
    if (!batchNo.startsWith(normalizedPrefix)) continue;

    const suffix = batchNo.slice(normalizedPrefix.length);
    if (!/^\d+$/.test(suffix)) continue;

    const sequence = Number(suffix);
    if (Number.isSafeInteger(sequence) && sequence >= 1) {
      highestSequence = Math.max(highestSequence, sequence);
    }
  }

  const nextSequence = highestSequence + 1;
  return `${normalizedPrefix}${String(nextSequence).padStart(2, '0')}`;
}

async function getTodayBatchPrefix(client) {
  const result = await client.query(
    "SELECT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYMMDD') AS batch_prefix"
  );
  return result.rows[0].batch_prefix;
}

async function getNextBatchNo(client) {
  const prefix = await getTodayBatchPrefix(client);
  const result = await client.query(
    `SELECT batch_no
       FROM production_batches
      WHERE batch_no=$1 OR batch_no ~ $2`,
    [prefix, `^${prefix}[0-9]+$`]
  );
  return nextBatchNo(prefix, result.rows.map(row => row.batch_no));
}

async function getNextLockedBatchNo(client) {
  const prefix = await getTodayBatchPrefix(client);
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [prefix]);
  const result = await client.query(
    `SELECT batch_no
       FROM production_batches
      WHERE batch_no=$1 OR batch_no ~ $2`,
    [prefix, `^${prefix}[0-9]+$`]
  );
  return nextBatchNo(prefix, result.rows.map(row => row.batch_no));
}

module.exports = { nextBatchNo, getNextBatchNo, getNextLockedBatchNo };
