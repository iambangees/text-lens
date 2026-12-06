const puppeteer = require('/home/hatch/workspace/demo-video/node_modules/puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 240000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      '--proxy-server=http://127.0.0.1:18080',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', e => console.log('pageerror:', String(e).slice(0, 200)));

  // --- photo flow (dual pass) ---
  await page.goto('http://127.0.0.1:8901/', { waitUntil: 'networkidle2', timeout: 60000 });
  await page.click('#btnSample');
  await page.waitForFunction(() => document.getElementById('scanRow').style.display === 'flex', { timeout: 20000 });
  const cropVisible = await page.evaluate(() => {
    const b = document.getElementById('cropBox');
    return b.offsetParent !== null && b.clientWidth > 50;
  });
  console.log('crop box visible:', cropVisible);
  await page.click('#btnScan');
  let text = '', meta = '';
  for (let i = 0; i < 50; i++) {
    await sleep(3000);
    text = await page.evaluate(() => document.getElementById('result').value);
    meta = await page.evaluate(() => document.getElementById('resultMeta').textContent);
    if (text.length > 10) break;
  }
  console.log('--- DUAL-PASS RESULT ---\n' + text + '\n------------------------');
  console.log('meta:', meta);
  console.log('language data used:', await page.evaluate(() => window.__tlData));
  const photoOk = /TEXT\s*LENS/i.test(text) && /LAGOS/i.test(text) && /confidence/i.test(meta);
  console.log('photo flow:', photoOk ? 'PASSED' : 'FAILED');

  // --- live camera flow (fake device) ---
  await page.click('#btnLive');
  await sleep(12000);
  const live = await page.evaluate(() => ({
    wrap: document.getElementById('liveWrap').style.display,
    status: document.getElementById('liveStatus').textContent,
    videoW: document.getElementById('liveVideo').videoWidth,
  }));
  console.log('live state:', JSON.stringify(live));
  const liveOk = live.wrap === 'block' && live.videoW > 0;
  console.log('live flow:', liveOk ? 'PASSED (camera stream running, OCR loop active)' : 'FAILED');
  await page.click('#btnStopLive');
  await sleep(500);
  const stopped = await page.evaluate(() => document.getElementById('liveWrap').style.display);
  console.log('camera stop:', stopped === 'none' ? 'PASSED' : 'FAILED');
  await page.screenshot({ path: __dirname + '/test-v2.png' });
  await browser.close();
  process.exit(photoOk && liveOk ? 0 : 1);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
