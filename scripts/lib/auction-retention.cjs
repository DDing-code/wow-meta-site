const assert = require('node:assert/strict');
const fs = require('node:fs');
const HOUR = 3600000;
const HOURLY_RETENTION_DAYS = 7;
const MAX_PUBLISH_BYTES = 80 * 1024 * 1024;

// Anchor to the newest official observation, never the runner clock or an item's
// last sale. A frozen snapshot must compact identically on every replay.
function compactSnapshot(snapshot, days = HOURLY_RETENTION_DAYS) {
  assert.ok(Number.isSafeInteger(days) && days > 0, '시간봉 보존 일수 오류');
  assert.ok(snapshot.markets.length > 0 && snapshot.markets.every(m => Number.isSafeInteger(m.snapshotAt) && m.snapshotAt > 0), '경매장 관측 시각 오류');
  const latestHour = Math.floor(Math.max(...snapshot.markets.map(m => m.snapshotAt)) / HOUR) * HOUR;
  const cutoff = latestHour - (days * 24 - 1) * HOUR;
  return { ...snapshot, markets: snapshot.markets.map(market => ({
    ...market, items: market.items.map(item => ({
      ...item, hourlyCandles: (item.hourlyCandles || []).filter(row => row.time >= cutoff),
    })),
  })) };
}

function assertPublishSize(bytes, limit = MAX_PUBLISH_BYTES) {
  assert.ok(Number.isSafeInteger(limit) && limit > 0 && limit <= MAX_PUBLISH_BYTES, '게시 크기 제한 오류');
  assert.ok(bytes <= limit,
    `한국 경매장 게시 중단: JSON ${bytes} bytes > ${limit} bytes 제한 (최대 80 MiB). 기존 게시 파일과 Git 이력을 유지합니다. 보존 정책을 검토하세요.`);
  return bytes;
}

function writeSnapshot(output, snapshot, limit = MAX_PUBLISH_BYTES) {
  const serialized = `${JSON.stringify(snapshot)}\n`;
  const bytes = assertPublishSize(Buffer.byteLength(serialized, 'utf8'), limit);
  fs.writeFileSync(`${output}.tmp`, serialized);
  fs.renameSync(`${output}.tmp`, output);
  return bytes;
}

if (require.main === module) {
  try {
    const bytes = assertPublishSize(fs.statSync(process.argv[2]).size);
    console.log(`한국 경매장 게시 크기 확인: ${bytes} / ${MAX_PUBLISH_BYTES} bytes (80 MiB)`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { HOUR, HOURLY_RETENTION_DAYS, MAX_PUBLISH_BYTES, compactSnapshot, assertPublishSize, writeSnapshot };
