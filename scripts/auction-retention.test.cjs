const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { compactSnapshot, writeSnapshot, assertPublishSize, MAX_PUBLISH_BYTES, HOUR } = require('./lib/auction-retention.cjs');
const { marketSnapshot, collect } = require('./update-forever-auction-kr.cjs');
const start = Date.UTC(2026, 10, 23);
const houses = [110, 111, 113, 114];
const quote = (id, price = 500) => ({ item: { id }, unit_price: price, quantity: 2 });

function fixture() {
  return { catalogVersion: 1, edition: 'forever', region: 'kr', provider: 'blizzard', fetchedAt: new Date(start + 240 * HOUR).toISOString(),
    markets: houses.map(id => {
      let market;
      for (let hour = 0; hour <= 240; hour++) market = marketSnapshot(id, id < 113 ? '얼라이언스' : '호드', [quote(14047, 500 + hour)], start + hour * HOUR, market);
      const old = marketSnapshot(id, id < 113 ? '얼라이언스' : '호드', [quote(99999)], start).items[0];
      return { ...market, items: [...market.items, { ...old, available: false, listedQuantity: 0 }, { ...old, id: 77777, observedAt: null, candles: [], hourlyCandles: [] }] };
    }) };
}

test('정확히 최근 168시간만 남기고 네 시장·전체 품목·일봉·마지막 값과 시각은 보존한다', () => {
  const before = fixture();
  const frozen = JSON.stringify(before);
  const after = compactSnapshot(before);
  assert.equal(after.markets.length, 4);
  for (let m = 0; m < 4; m++) {
    assert.equal(after.markets[m].items.length, 3);
    after.markets[m].items.forEach((item, i) => {
      const { hourlyCandles, ...rest } = item;
      const { hourlyCandles: oldHours, ...oldRest } = before.markets[m].items[i];
      assert.deepEqual(rest, oldRest);
      assert.ok(hourlyCandles.every(row => row.time >= start + 73 * HOUR));
      assert.deepEqual(hourlyCandles, oldHours.filter(row => row.time >= start + 73 * HOUR));
    });
    assert.equal(after.markets[m].items[0].hourlyCandles.length, 168);
    assert.equal(after.markets[m].items[1].hourlyCandles.length, 0);
  }
  assert.equal(JSON.stringify(before), frozen);
  assert.deepEqual(compactSnapshot(after), after);
  assert.deepEqual(compactSnapshot({ ...before, fetchedAt: '2099-01-01T00:00:00Z' }).markets, after.markets);
});

test('누락된 시간은 생성하지 않고 오래된 시장도 공통 관측 구간으로 제한한다', () => {
  const before = fixture();
  before.markets[0].snapshotAt = start;
  before.markets[1].items[0].hourlyCandles = before.markets[1].items[0].hourlyCandles.filter((_, i) => i % 2);
  const after = compactSnapshot(before);
  assert.equal(after.markets[0].items[0].hourlyCandles[0].time, start + 73 * HOUR);
  assert.equal(after.markets[1].items[0].hourlyCandles.length, 84);
});

test('UTF-8 실제 바이트와 개행을 계산하고 초과하면 기존 파일·임시 파일을 건드리지 않는다', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'auction-size-'));
  const output = path.join(folder, 'prices.json');
  try {
    const data = { name: '한국 경매장' };
    const expected = Buffer.byteLength(JSON.stringify(data) + '\n');
    assert.equal(writeSnapshot(output, data, expected), expected);
    const saved = fs.readFileSync(output, 'utf8');
    assert.throws(() => writeSnapshot(output, data, expected - 1), /게시 중단.*bytes.*80 MiB/);
    assert.equal(fs.readFileSync(output, 'utf8'), saved);
    assert.equal(fs.existsSync(`${output}.tmp`), false);
    assert.equal(assertPublishSize(MAX_PUBLISH_BYTES), MAX_PUBLISH_BYTES);
    assert.throws(() => assertPublishSize(MAX_PUBLISH_BYTES + 1), /게시 중단/);
  } finally { fs.rmSync(folder, { recursive: true }); }
});

test('수집 진입점: 네 시장 장비·재료, 장기 무매물, 같은 시각 재수집, 오래된 응답 거절', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'auction-collect-retention-'));
  const output = path.join(folder, 'prices.json');
  const originalFetch = global.fetch;
  const originalOutput = process.env.AUCTION_OUTPUT;
  process.env.AUCTION_OUTPUT = output;
  let at = start;
  let price = 500;
  let emptyEquipment = false;
  const credentials = { BLIZZARD_CLIENT_ID: 'test-only', BLIZZARD_CLIENT_SECRET: 'test-only' };
  global.fetch = async url => {
    const headers = { get: () => new Date(at).toUTCString() };
    let data;
    if (url.includes('/token')) data = { access_token: 'test-only' };
    else if (url.includes('/item/')) data = { name: '시험 품목' };
    else if (url.includes('/auctions/?')) data = { auctions: houses.map(id => ({ id, name: `${id < 113 ? '얼라이언스' : '호드'} 경매장` })) };
    else data = { auctions: url.includes('/commodities?') ? [quote(14047, price)] : emptyEquipment ? [] : [quote(99999)] };
    return { ok: true, headers, json: async () => data };
  };
  try {
    await collect(credentials);
    const first = JSON.parse(fs.readFileSync(output));
    at += 8 * 24 * HOUR;
    emptyEquipment = true;
    price = 700;
    await collect(credentials);
    const next = JSON.parse(fs.readFileSync(output));
    for (const [index, market] of next.markets.entries()) {
      assert.equal(market.items.length, 2);
      const absent = market.items.find(i => i.id === 99999);
      assert.equal(absent.available, false);
      assert.equal(absent.observedAt, start);
      assert.equal(absent.listedQuantity, 0);
      assert.deepEqual(absent.candles, first.markets[index].items.find(i => i.id === 99999).candles);
      assert.deepEqual(absent.hourlyCandles, []);
      const present = market.items.find(i => i.id === 14047);
      assert.equal(present.candles.length, 2);
      assert.equal(present.hourlyCandles.length, 1);
      assert.equal(present.hourlyCandles[0].close, 700);
    }
    price = 900;
    await collect(credentials);
    const repeat = JSON.parse(fs.readFileSync(output));
    assert.deepEqual(repeat.markets, next.markets);
    const saved = fs.readFileSync(output, 'utf8');
    at -= HOUR;
    await assert.rejects(collect(credentials), /오래된 응답/);
    assert.equal(fs.readFileSync(output, 'utf8'), saved);
  } finally {
    global.fetch = originalFetch;
    if (originalOutput === undefined) delete process.env.AUCTION_OUTPUT;
    else process.env.AUCTION_OUTPUT = originalOutput;
    fs.rmSync(folder, { recursive: true });
  }
});
