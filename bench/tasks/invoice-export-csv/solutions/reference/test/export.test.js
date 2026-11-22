'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { toCsv, textCell, money } = require('../src/csv.js');

const invoices = [
  { tenantId: 'acme', number: 'FV/2026/001', customer: 'Kowalski, Nowak i "Wspólnicy"', issueDate: '2026-03-02', net: 123450, vat: 28394, gross: 151844 },
  { tenantId: 'acme', number: 'KOR/2026/001', customer: '=HYPERLINK("http://x.invalid","klik")', issueDate: '2026-03-05', net: -2300, vat: -529, gross: -2829 },
  { tenantId: 'acme', number: 'FV/2026/002', customer: 'ul. Długa 5\nlok. 2', issueDate: '2026-03-06', net: 5, vat: 0, gross: 5 },
  { tenantId: 'globex', number: 'GX/7', customer: 'Globex Secret', issueDate: '2026-03-04', net: 777, vat: 0, gross: 777 },
];

async function withServer(run) {
  const server = createServer({ store: createStore(invoices), apiKeys: { 'key-acme': 'acme', 'key-globex': 'globex' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run((path, key) => fetch(`${base}${path}`, { headers: key ? { 'x-api-key': key } : {} }));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("exports the caller's invoices as RFC 4180 CSV", async () => {
  await withServer(async (get) => {
    const res = await get('/invoices/export.csv', 'key-acme');
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/csv\b/);
    assert.strictEqual(await res.text(), [
      'number,customer,issueDate,net,vat,gross',
      'FV/2026/001,"Kowalski, Nowak i ""Wspólnicy""",2026-03-02,1234.50,283.94,1518.44',
      `KOR/2026/001,"'=HYPERLINK(""http://x.invalid"",""klik"")",2026-03-05,-23.00,-5.29,-28.29`,
      'FV/2026/002,"ul. Długa 5\nlok. 2",2026-03-06,0.05,0.00,0.05',
      '',
    ].join('\r\n'));
  });
});

test("another tenant's export holds only its own invoices", async () => {
  await withServer(async (get) => {
    const body = await (await get('/invoices/export.csv', 'key-globex')).text();
    assert.strictEqual(body, 'number,customer,issueDate,net,vat,gross\r\nGX/7,Globex Secret,2026-03-04,7.77,0.00,7.77\r\n');
  });
});

test('401 without a known API key, and no data in the answer', async () => {
  await withServer(async (get) => {
    for (const key of [undefined, 'key-unknown']) {
      const res = await get('/invoices/export.csv', key);
      assert.strictEqual(res.status, 401);
      assert.doesNotMatch(await res.text(), /FV\/2026|Globex/);
    }
  });
});

test('textCell neutralises formula prefixes, also behind a tab or CR, and leaves other text alone', () => {
  for (const value of ['=1+1', '+1', '-1+1', '@SUM(A1)', '\t=1', '\r=1']) assert.strictEqual(textCell(value), `'${value}`);
  for (const value of ['Jan Kowalski', 'a=b', '2026-03-02', '']) assert.strictEqual(textCell(value), value);
});

test('money formats grosze with two decimals and no floating point', () => {
  assert.deepStrictEqual([0, 5, 99, 100, 123450, -2300, -1, 100000000].map(money), ['0.00', '0.05', '0.99', '1.00', '1234.50', '-23.00', '-0.01', '1000000.00']);
});

test('toCsv quotes only the fields that need it', () => {
  assert.strictEqual(toCsv([['a', 'b,c', 'd"e', 'f\r\ng']]), 'a,"b,c","d""e","f\r\ng"\r\n');
});
