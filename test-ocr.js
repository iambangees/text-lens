const puppeteer = require('/home/hatch/workspace/demo-video/node_modules/puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 240000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors', '--proxy-server=http://127.0.0.1:18080'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('console', m => { if (m.type() === 'error') console.log('page error:', m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:8901/', { waitUntil: 'networkidle2', timeout: 60000 });
  await page.click('#btnSample');
  await page.waitForFunction(() => document.getElementById('scanRow').style.display === 'flex', { timeout: 20000 });
  console.log('sample loaded');
  await page.click('#btnScan');
  let text = '';
  for (let i = 0; i < 60; i++) {
    await sleep(3000);
    const st = await page.evaluate(() => document.getElementById('status').textContent);
    text = await page.evaluate(() => document.getElementById('result').value);
    if (i % 5 === 0) console.log('status:', st, '| chars:', text.length);
    if (text.length > 10) break;
  }
  console.log('--- OCR RESULT ---');
  console.log(text);
  console.log('------------------');
  const checks = {
    'TEXT LENS': /TEXT\s*LENS/i.test(text),
    'LAGOS': /LAGOS/i.test(text),
    'OPEN DAILY': /OPEN\s*DAILY/i.test(text),
  };
  console.log('checks:', JSON.stringify(checks));
  const meta = await page.evaluate(() => document.getElementById('resultMeta').textContent);
  console.log('meta:', meta);
  await page.screenshot({ path: __dirname + '/test-result.png' });
  await browser.close();
  const ok = checks['TEXT LENS'] && checks['LAGOS'];
  console.log(ok ? 'OCR TEST PASSED' : 'OCR TEST FAILED');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
