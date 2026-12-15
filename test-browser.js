/* Text Lens — headless browser checks: page health, icon system,
   zero-emoji DOM scan, sample preview + crop, history + contact chips,
   copy button state, overflow. OCR itself needs the CDN engine
   (test-v2.js covers it where the network allows).
   Serve first:  python3 -m http.server 8901 --directory site
   Then:         node test-browser.js */
const puppeteer = require('/home/hatch/workspace/demo-video/node_modules/puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function log(name, ok, extra) { results.push([name, ok]); console.log((ok ? 'PASS' : 'FAIL') + ' — ' + name + (extra ? ' :: ' + extra : '')); }

(async () => {
  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + String(e).slice(0, 200)));
  page.on('console', m => {
    if (m.type() === 'error' && !/ERR_PROXY|ERR_TUNNEL|Failed to load resource/.test(m.text()))
      errors.push('console: ' + m.text().slice(0, 200));
  });

  /* seed a history entry with contacts before load */
  await page.goto('http://127.0.0.1:8901/', { waitUntil: 'networkidle2', timeout: 60000 });
  await page.evaluate(() => {
    localStorage.setItem('tl-history-v1', JSON.stringify([{
      text: 'TEXT LENS LAGOS\nCall 0803 123 4567 or mail help@example.com',
      ts: Date.now(),
    }]));
  });
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(600);

  log('no page errors on load', errors.length === 0, errors.join(' | '));

  const iconStats = await page.evaluate(() => ({
    svgs: document.querySelectorAll('svg.ic').length,
    brand: !!document.querySelector('.brand-tile svg.ic'),
    drop: !!document.querySelector('.drop-ic svg.ic'),
    buttons: [...document.querySelectorAll('button')].filter(b => b.querySelector('svg.ic')).length,
    buttonTotal: document.querySelectorAll('button').length,
    histIcon: !!document.querySelector('#histList .item svg.ic'),
  }));
  log('svg icons rendered', iconStats.svgs >= 18, iconStats.svgs + ' svgs');
  log('brand + drop zone iconed', iconStats.brand && iconStats.drop);
  log('all buttons iconed', iconStats.buttons === iconStats.buttonTotal,
    iconStats.buttons + '/' + iconStats.buttonTotal);
  log('history item iconed', iconStats.histIcon);

  log('zero emoji in rendered DOM', await page.evaluate(() => {
    const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const text = document.body.innerText;
    const attrs = [...document.querySelectorAll('[placeholder],[aria-label],[title]')]
      .map(e => (e.getAttribute('placeholder') || '') + (e.getAttribute('aria-label') || '') + (e.getAttribute('title') || '')).join(' ');
    const opts = [...document.querySelectorAll('option')].map(o => o.textContent).join(' ');
    return !EMOJI.test(text) && !EMOJI.test(attrs) && !EMOJI.test(opts);
  }));

  log('footer is single hub link', await page.evaluate(() => {
    const hrefs = [...document.querySelectorAll('footer a')].map(a => a.href);
    return hrefs.length === 1 && hrefs[0].includes('/bangees-hub/');
  }));

  /* history click -> result + contact chips with icons */
  await page.click('#histList .item');
  await sleep(500);
  const chips = await page.evaluate(() => ({
    visible: document.getElementById('resultCard').style.display === 'block',
    text: document.getElementById('result').value,
    chipCount: document.querySelectorAll('#chips a').length,
    chipIcons: document.querySelectorAll('#chips a svg.ic').length,
    metaIcon: !!document.querySelector('#resultMeta svg.ic'),
  }));
  log('history click shows result', chips.visible && /LAGOS/.test(chips.text));
  log('contact chips iconed (phone + email)', chips.chipCount >= 2 && chips.chipIcons === chips.chipCount,
    chips.chipIcons + '/' + chips.chipCount);
  log('result meta iconed', chips.metaIcon);

  /* copy button flips to Copied state with check icon */
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.resolve();
  }).catch(() => {});
  await page.click('#btnCopy');
  await sleep(400);
  log('copy button shows Copied + check', await page.evaluate(() =>
    /Copied/.test(document.getElementById('btnCopy').textContent) &&
    !!document.querySelector('#btnCopy svg.ic')));
  await sleep(1800);
  log('copy button restores', await page.evaluate(() =>
    /Copy text/.test(document.getElementById('btnCopy').textContent)));

  /* sample photo preview + crop box + scan row */
  await page.click('#btnSample');
  await page.waitForFunction(() => document.getElementById('scanRow').style.display === 'flex', { timeout: 20000 });
  await page.waitForFunction(() => {
    const b = document.getElementById('cropBox');
    const img = document.getElementById('preview');
    return img.complete && img.naturalWidth > 0 && b.clientWidth > 50 && b.clientHeight > 50;
  }, { timeout: 20000 }).catch(() => {});
  await sleep(400);
  const crop = await page.evaluate(() => {
    const b = document.getElementById('cropBox');
    return {
      visible: b.clientWidth > 50 && b.clientHeight > 50 && getComputedStyle(b).display !== 'none',
      handleIcon: !!document.querySelector('#cropHandle svg.ic'),
      hint: document.getElementById('cropHint').textContent,
      hintIcon: !!document.querySelector('#cropHint svg.ic'),
      status: document.getElementById('status').textContent,
    };
  });
  log('sample preview + crop box visible', crop.visible);
  log('crop handle + hint iconed', crop.handleIcon && crop.hintIcon && /cropping close/.test(crop.hint));
  log('status line set', /Photo ready/.test(crop.status), crop.status);

  /* mode select has no emoji, three modes */
  log('mode select clean', await page.evaluate(() => {
    const opts = [...document.querySelectorAll('#modeSel option')].map(o => o.value);
    return opts.join(',') === 'document,sign,screen';
  }));

  /* clear history */
  await page.click('#btnClearHist');
  await sleep(300);
  log('clear history hides card', await page.evaluate(() =>
    document.getElementById('histCard').style.display === 'none'));

  /* screenshots + overflow */
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await page.screenshot({ path: __dirname + '/test-screenshot-mobile.png' });
  await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(400);
  log('no horizontal overflow at 360px', await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await sleep(400);
  log('no horizontal overflow at desktop', await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  await page.screenshot({ path: __dirname + '/test-screenshot-desktop.png' });
  log('screenshots saved', true);
  log('no page errors through whole run', errors.length === 0, errors.join(' | '));

  await browser.close();
  const passed = results.filter(r => r[1]).length;
  console.log('\n' + passed + '/' + results.length + ' browser tests passed');
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
