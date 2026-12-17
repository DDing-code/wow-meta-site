// Offline replay: node scripts/replay-forever-auction-retention.cjs INPUT [OUTPUT]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { compactSnapshot, writeSnapshot } = require('./lib/auction-retention.cjs');
const raw = fs.readFileSync(process.argv[2]);
const original = JSON.parse(raw);
console.log(JSON.stringify({ sourceBytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex'), fetchedAt: original.fetchedAt, markets: original.markets.map(m => ({ houseId: m.houseId, items: m.items.length })) }));
for (const days of [3, 7, 14]) {
  const compacted = compactSnapshot(original, days);
  for (const [m, market] of compacted.markets.entries()) {
    assert.equal(market.items.length, original.markets[m].items.length);
    for (const [i, item] of market.items.entries()) {
      const { hourlyCandles, ...metadata } = item;
      const { hourlyCandles: oldHours, ...oldMetadata } = original.markets[m].items[i];
      assert.deepEqual(metadata, oldMetadata);
      assert.ok(hourlyCandles.length <= days * 24);
      const kept = new Set(hourlyCandles.map(row => row.time));
      assert.deepEqual(hourlyCandles, oldHours.filter(row => kept.has(row.time)));
    }
  }
  console.log(JSON.stringify({ days, bytes: Buffer.byteLength(JSON.stringify(compacted) + '\n'), hourlyCandles: compacted.markets.reduce((sum, m) => sum + m.items.reduce((n, i) => n + i.hourlyCandles.length, 0), 0) }));
  if (days === 7 && process.argv[3]) writeSnapshot(process.argv[3], compacted);
}
