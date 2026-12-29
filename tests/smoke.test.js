// End-to-end smoke test. Serves the repo, opens index.html in headless
// Chromium with fake Claude capabilities (dictation,
// downloads), and checks the main flows.
//
//   npm install && npx playwright install chromium   (first time)
//   npm run build && npm test

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

function serve() {
  const server = http.createServer((req, res) => {
    let file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, () => r(server)));
}

// Installed before the page's own script runs.
function fakeClaude() {
  window.__calls = [];
  window.__saved = null;
  window.__say = '';
  window.__spoken = [];
  window.__t0 = Date.now(); // rows recorded from here on are this page's (the old Sheet appends)
  let onFinal = () => {}, onState = () => {};
  const caps = {
    dictation: {
      start: async () => { window.__micStarts = (window.__micStarts || 0) + 1; onState({ state: 'listening' }); setTimeout(() => { onFinal({ text: window.__say }); onState({ state: 'idle' }); }, 20); },
      stop: async () => {},
      onPartial() {}, onFinal(f) { onFinal = f; }, onState(f) { onState = f; },
    },
    downloads: { save: async r => { window.__saved = r; return { status: 'saved' }; } },
  };
  window.claude = { use: async name => caps[name] ?? null };
  if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text);
}

// This page's recorded rows from local history, in the shape the old Sheet rows had (the Sheet was removed in 0.14).
const appends = (page, tab) => page.evaluate(tab => {
  const t0 = window.__t0 || 0, q = s => "'" + s;
  if (tab === 'Lookups') return JSON.parse(localStorage.getItem('sb.lookups') || '[]').filter(r => r.t >= t0).map(r => ['', q(r.w), r.ok ? 'Yes' : r.mode === 'quick' ? 'Quick' : 'No']);
  return JSON.parse(localStorage.getItem('sb.log') || '[]').filter(r => r.t >= t0).map(r => ['', q(r.w), q(r.typed), r.ok ? 'Correct' : 'Wrong', r.type, [r.from || 'practice', r.hints ? `${r.hints} hint${r.hints === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')]);
}, tab);
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim());
const visible = (page, sel) => page.isVisible(sel);
// The words in the Wordbook's Words to work on (it replaced the sidebar's trickiest words), then back to where you were.
const workWords = async page => {
  const was = await page.$eval('#tabs [aria-selected=true]', b => b.id);
  await page.click('#tab-wordbook');
  const ws = await page.$$eval('#wb-work [data-word]', bs => bs.map(b => b.dataset.word).join(' '));
  await page.click(`#${was}`);
  return ws;
};

(async () => {
  const server = await serve();
  const url = `http://localhost:${server.address().port}/index.html`;
  const browser = await chromium.launch();
  const errors = [];
  let passed = 0;
  const check = async (name, fn) => { await fn(); passed++; console.log(`  ok  ${name}`); };

  try {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(fakeClaude);
    await page.goto(url);

    await check('first visit shows a three-step introduction, once', async () => {
      await page.waitForSelector('#intro[open]');
      assert.match(await text(page, '#intro'), /Welcome to Letterwise/);
      await page.click('#in-next');
      await page.click('#in-play');
      assert.deepEqual(await page.evaluate(() => window.__spoken.slice(-1)), ['necessary']);
      await page.click('#in-next');
      await page.click('#in-next'); // Start
      assert.equal(await page.$eval('#intro', d => d.open), false);
      await page.reload();
      await page.waitForTimeout(300);
      assert.equal(await page.$eval('#intro', d => d.open), false, 'intro must not reappear');
    });

    await check('history saved in this browser is read back after a reload', async () => {
      // The history the later checks build on (a miss of necessary, rhythm right), as earlier versions saved it.
      await page.evaluate(() => {
        const t = s => new Date(s).getTime();
        localStorage.setItem('sb.log', JSON.stringify([
          { t: t('2026-12-20T09:00:01'), w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters', hints: 0 },
          { t: t('2026-12-20T09:01:00'), w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 }]));
        localStorage.setItem('sb.sheet', 'OLD_SHEET_ID'); localStorage.setItem('sb.pending', '[]'); // left by the removed Google Sheet
      });
      await page.reload(); await page.waitForFunction(() => !document.querySelector('main').inert);
      assert.equal(await workWords(page), 'necessary');
      await page.click('#save');
      assert.equal(await text(page, '#sv-where'), 'This browser');
      await page.click('#sv-close');
      assert.deepEqual(await page.evaluate(() => [localStorage.getItem('sb.sheet'), localStorage.getItem('sb.pending')]), [null, null], 'the old Sheet keys are cleared');
    });

    await check('reading comfort: font, letter spacing and text size apply live', async () => {
      await page.click('#gear');
      await page.selectOption('#o-font', 'atkinson');
      await page.$eval('#o-ls', e => { e.value = '0.16'; e.dispatchEvent(new Event('input')); });
      await page.selectOption('#o-scale', '1.3');
      await page.check('#o-sounds');
      await page.click('#o-done');
      const css = await page.evaluate(() => ({ ls: getComputedStyle(document.documentElement).getPropertyValue('--ls').trim(), size: getComputedStyle(document.documentElement).fontSize, font: !!document.getElementById('font-atkinson') }));
      assert.deepEqual(css, { ls: '0.16em', size: '22.1px', font: true }); // 17px x 1.3
      await page.click('#gear');
      await page.selectOption('#o-font', 'standard');
      await page.$eval('#o-ls', e => { e.value = '0.04'; e.dispatchEvent(new Event('input')); });
      await page.selectOption('#o-scale', '1');
      await page.click('#o-done');
    });

    await check('practice: wrong answer explains, shows tiles, then look-cover-write', async () => {
      await page.click('#tab-wordbook');
      await page.click('#wb-work [data-word="necessary"]'); // a Wordbook row opens the word's history
      assert.match(await text(page, '#wd-parts'), /nec · es · sary/);
      await page.click('#wd-practice'); // a one-word round
      assert.equal(await text(page, '#p-count'), '1 of 1');
      // A phone keyboard's Done key closes the keyboard without checking: the page needs its own button.
      assert.ok(await visible(page, '#p-check'), 'Check button while asking');
      await page.$eval('#p-in', e => e.blur());
      await page.click('#p-check'); // nothing typed: brings the keyboard back instead of checking
      assert.equal(await page.evaluate(() => document.activeElement.id), 'p-in', 'empty Check focuses the answer box');
      assert.equal(await page.$eval('#p-fb', e => e.textContent), '', 'empty Check gives no verdict');
      assert.equal((await appends(page, 'Practice')).length, 0, 'empty Check logs nothing');
      // Focused but no keyboard (Android back key, iPhone's automatic focus): Check blurs and refocuses so one comes up.
      await page.evaluate(() => { window.__fx = []; const b = document.getElementById('p-in'); b.addEventListener('focusout', () => window.__fx.push('out')); b.addEventListener('focusin', () => window.__fx.push('in')); });
      await page.click('#p-check');
      assert.deepEqual(await page.evaluate(() => window.__fx), ['out', 'in'], 'empty Check on a focused box refocuses it');
      await page.evaluate(() => { window.__fx = []; });
      await page.press('#p-in', 'Enter'); // Enter or Go with nothing typed: the keyboard is up, leave it alone
      assert.deepEqual(await page.evaluate(() => window.__fx), [], 'empty Enter does not bounce the keyboard');
      await page.fill('#p-in', 'neccesary');
      await page.click('#p-check');
      assert.equal(await text(page, '#p-fb .verdict'), 'Not quite');
      assert.equal(await text(page, '#p-fb .explain'), 'necessary has only one c and double s.');
      assert.equal(await page.$$eval('#p-fb .tiles .tile.extra', t => t.length), 1);
      assert.ok(await visible(page, '#p-study'));
      assert.equal(await page.isVisible('#p-in'), false, 'answer box hidden while studying');
      const row = (await appends(page, 'Practice')).at(-1);
      assert.deepEqual(row.slice(1, 5), ["'necessary", "'neccesary", 'Wrong', 'Double letters']);
      await page.keyboard.type('n'); // typing while studying hides the word and keeps the letter
      assert.equal(await text(page, '#p-inlbl'), 'Now type it from memory');
      assert.equal(await page.inputValue('#p-in'), 'n');
      assert.equal(await page.$('#p-sword').then(e => e.isVisible()), false, 'word hidden while recalling');
      assert.ok(await visible(page, '#p-check'), 'Check button while typing from memory');
      await page.fill('#p-in', 'necesary');
      await page.click('#p-check');
      assert.equal(await text(page, '#p-fb .verdict'), 'Close. Look once more.', 'a near retype is "Close."');
      await page.click('#p-hide');
      await page.fill('#p-in', 'necessary');
      await page.click('#p-check');
      assert.equal(await text(page, '#p-fb .verdict'), 'Got it');
      assert.ok(await visible(page, '#p-askbox'), 'the answer box stays on screen (and editable) after a right answer');
      assert.equal(await page.inputValue('#p-in'), '', 'cleared, ready for the next word');
      assert.equal(await page.$eval('#p-fb .tiles', e => [e.getAttribute('role'), e.getAttribute('aria-label')].join()), 'img,necessary');
      assert.equal(await visible(page, '#p-check'), false, 'no Check button after a right answer');
      await page.$eval('#p-askbox', f => f.requestSubmit()); // a second submit from the same press (before the key is let go) does nothing
      assert.equal(await text(page, '#p-fb .verdict'), 'Got it');
      assert.equal((await appends(page, 'Practice')).length, 1, 'only the first attempt is logged');
      await page.waitForFunction(() => document.getElementById('p-count').textContent === '2 of 2');
      assert.ok(await visible(page, '#p-check'), 'Check is back for the next word');
      assert.equal(await page.$$eval('#p-dots i.bad', d => d.length), 1);
    });

    await check('practice: keyboard shortcuts, hints and end-of-round review', async () => {
      await page.press('#p-in', ' ');
      assert.equal(await page.inputValue('#p-in'), '', 'space replays instead of typing');
      assert.equal((await page.evaluate(() => window.__spoken)).at(-1), 'necessary');
      await page.press('#p-in', '?');
      assert.equal(await page.$$eval('#p-hintview .blanks span', s => s.length), 9);
      assert.equal(await page.$$eval('#p-hintview .blanks span', s => new Set(s.map(x => Math.round(x.getBoundingClientRect().top))).size), 1, 'blanks on one line');
      await page.click('#p-hintbtn');
      assert.equal(await page.$eval('#p-hintview .blanks span', s => s.textContent), 'n');
      await page.fill('#p-in', 'necessary');
      await page.press('#p-in', 'Enter');
      assert.equal((await appends(page, 'Practice')).at(-1)[5], 'practice, 2 hints');
      await page.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(page, '#p-dtitle'), '1 word practiced');
      assert.match(await text(page, '#p-rbody'), /necessary/);
      assert.match(await text(page, '#p-retry'), /Practice this word again now/);
      await page.click('#p-retry');
      await page.press('#p-in', 'Escape'); // show me
      assert.equal(await text(page, '#p-fb .verdict'), 'Here it is');
      assert.equal((await appends(page, 'Practice')).at(-1)[4], 'Did not know');
    });

    await check('practice: end a round early, and add a word to a running round', async () => {
      await page.click('#p-end'); // the shown word was queued to come back; end the round instead
      await page.waitForSelector('#p-done:not([hidden])');
      await page.click('#p-again');
      const before = await page.$$eval('#p-dots i', d => d.length);
      await page.click('#tab-wordbook');
      assert.equal(await text(page, '#wb-practice'), 'Back to your round', 'a running round is never thrown away');
      await page.click('#wb-practice');
      assert.equal(await page.$$eval('#p-dots i', d => d.length), before, 'Back to your round starts nothing');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'p-in', 'and puts you back in the answer box');
      await page.click('#tab-wordbook');
      await page.click('#wb-work [data-word="necessary"]');
      assert.equal(await text(page, '#wd-practice'), 'Back to your round', 'the word is in the round already');
      await page.click('#wd-practice');
      assert.equal(await text(page, '#p-ctx'), 'necessary is already in this round.', 'a missed word is in the round already');
      assert.equal(await page.$$eval('#p-dots i', d => d.length), before);
      await page.evaluate(() => openWord('zeitgeist'));
      await page.click('#wd-practice');
      assert.equal(await page.$$eval('#p-dots i', d => d.length), before + 1);
      assert.match(await text(page, '#p-ctx'), /zeitgeist is coming up next/);
      await page.fill('#p-in', 'qq'); await page.press('#p-in', 'Enter');
      await page.click('#p-end');
      assert.equal(await text(page, '#p-dtitle'), '1 word practiced', 'only answered words count, and never "0 right"');
    });

    await check('tabs: arrow keys move between sections', async () => {
      await page.focus('#tab-practice');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.isVisible('#lookup'), true);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-lookup');
    });

    await check('look up: learn mode, word parts, sound-alikes and big copy', async () => {
      await page.click('#tab-lookup');
      await page.click('label:has(#l-learn)');
      await page.evaluate(() => { window.__say = 'How do you spell principle?'; });
      await page.keyboard.press('m'); // shortcut
      await page.waitForFunction(() => document.getElementById('l-word').textContent === 'principle');
      assert.equal(await page.evaluate(() => window.__micStarts), 1);
      assert.equal(await text(page, '#l-parts'), 'prin · ci · ple');
      assert.match(await text(page, '#l-homo'), /principal: head of a school/);
      assert.equal(await page.isDisabled('#l-copy'), true);
      assert.ok(await visible(page, '#l-check'), 'Check button to unlock Copy');
      await page.$eval('#l-in', e => e.blur());
      await page.click('#l-check'); // nothing typed: back to the box, no verdict
      assert.equal(await page.evaluate(() => document.activeElement.id), 'l-in');
      assert.equal(await text(page, '#l-verdict'), '');
      await page.fill('#l-in', 'principal');
      await page.focus('#l-in');
      await page.evaluate(() => { window.__out = []; document.getElementById('l-in').addEventListener('focusout', () => window.__out.push('l-in')); });
      await page.click('#l-check');
      assert.deepEqual(await page.evaluate(() => window.__out), [], 'tapping Check keeps focus in the box (no Android keyboard flicker)');
      assert.match(await text(page, '#l-verdict'), /Not quite/);
      assert.equal(await page.isDisabled('#l-copy'), true);
      await page.fill('#l-in', 'principle');
      await page.click('#l-check');
      assert.equal(await text(page, '#l-verdict'), "Yes, that's it.");
      assert.equal(await visible(page, '#l-check'), false, 'Check gives way to Copy once unlocked');
      await page.fill('#l-in', 'principal'); await page.press('#l-in', 'Enter');
      assert.equal(await text(page, '#l-verdict'), "Yes, that's it.", 'once right, later submits change nothing');
      assert.equal(await page.isDisabled('#l-copy'), false);
      await page.click('#l-copy');
      await page.waitForFunction(() => document.getElementById('l-copy').textContent === 'Copied', null, { timeout: 3000 });
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'principle');
      assert.deepEqual((await appends(page, 'Lookups')).at(-1).slice(1), ["'principle", 'Yes']);
    });

    await check('settings opens on its heading, and a viewed look-up counts once you move on', async () => {
      await page.click('#gear');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'o-title', 'no picker opens by itself');
      await page.click('#o-done');
      await page.click('label:has(#l-learn)');
      const before = await page.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups') || '[]').length);
      await page.fill('#l-guess', 'nesesery'); await page.press('#l-guess', 'Enter');
      await page.click('#l-sugg [data-sugg]');
      assert.ok(await visible(page, '#l-check'), 'Check is back for a new word after an unlock');
      assert.equal(await page.isDisabled('#l-copy'), true, 'and Copy is locked again');
      await page.click('#tab-practice');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups') || '[]').length), before + 1);
      await page.click('#tab-lookup');
    });

    await check('look up: quick mode copies straight away', async () => {
      await page.click('label:has(#l-quick)');
      await page.evaluate(() => { window.__say = 'rhythm'; });
      await page.click('#l-mic');
      await page.waitForFunction(() => document.getElementById('l-word').textContent === 'rhythm');
      assert.equal(await page.isVisible('#l-in'), false);
      assert.equal(await page.isDisabled('#l-copy'), false);
      await page.click('#l-copy');
      assert.deepEqual((await appends(page, 'Lookups')).at(-1).slice(1), ["'rhythm", 'Quick']);
    });

    await check('letter tiles for a long word stay on one line on a 6.3-inch phone', async () => {
      const ctx = await browser.newContext({ viewport: { width: 402, height: 874 } });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      const tops = await pg.evaluate(() => {
        const box = document.createElement('div'); box.className = 'tiles'; box.style.setProperty('--n', '11');
        box.innerHTML = tilesHTML('acomodate', 'accommodate');
        document.getElementById('p-fb').append(box);
        document.getElementById('p-start').hidden = true; document.getElementById('p-run').hidden = false;
        return [...box.children].map(c => Math.round(c.getBoundingClientRect().top));
      });
      assert.equal(new Set(tops).size, 1, `tiles wrapped: ${tops}`);
      await ctx.close();
    });

    await check('big words fit on one line, even long ones on a small phone', async () => {
      await page.setViewportSize({ width: 360, height: 780 });
      for (const [guess, want] of [['acomodate', 'accommodate'], ['consienshus', 'conscientious'], ['mischevous', 'mischievous']]) {
        await page.fill('#l-guess', guess); await page.press('#l-guess', 'Enter');
        await page.click(`#l-sugg [data-sugg="${want}"]`);
        await page.waitForTimeout(100);
        const m = await page.$eval('#l-word', el => ({ fits: el.scrollWidth <= el.clientWidth + 1, lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)) }));
        assert.ok(m.fits && m.lines === 1, `${want} should fit on one line: ${JSON.stringify(m)}`);
      }
      await page.setViewportSize({ width: 1200, height: 900 });
    });

    await check('sound-it-out search finds words outside the practice list', async () => {
      await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('dict.json')));
      for (const [guess, want] of [['pnumonia', 'pneumonia'], ['choclate', 'chocolate'], ['rong', 'wrong'], ['sizzors', 'scissors']]) {
        await page.fill('#l-guess', guess);
        await page.press('#l-guess', 'Enter');
        const top = await page.$$eval('#l-sugg [data-sugg]', bs => bs.slice(0, 3).map(b => b.textContent));
        assert.ok(top.includes(want), `${guess} should suggest ${want}, got ${top}`);
      }
    });

    await check('progress: calendar, weekly accuracy chart with table, word history', async () => {
      await page.click('#tab-progress');
      assert.ok(await page.$$eval('#g-cal i', c => c.length) >= 56);
      assert.ok(await page.$$eval('#g-cal i.l1, #g-cal i.l2', c => c.length) >= 1, 'today is shaded');
      assert.ok((await page.$eval('#g-acc path', p => p.getAttribute('d'))).startsWith('M'));
      assert.ok(await page.$$eval('#g-acctable tr', r => r.length) >= 1);
      await page.hover('#g-hit');
      assert.equal(await page.isVisible('#tip'), true);
      assert.match(await text(page, '#g-week'), /^Last 7 days: \d+% right, from \d+ answers\.$/);
      await page.click('#tab-wordbook');
      await page.click('#wordbook [data-word="necessary"]');
      assert.ok(await page.$$eval('#wd-hist tr', r => r.length) >= 3);
      await page.click('#wd-close');
    });

    await check('Anki export has import headers and spoken cards', async () => {
      await page.click('#tab-wordbook');
      await page.click('#wb-anki');
      assert.equal(await page.inputValue('#a-which'), 'both', 'the Wordbook opens it with missed and looked up');
      await page.click('#a-dl');
      const saved = await page.evaluate(() => window.__saved);
      assert.match(saved.filename, /\.txt$/);
      const lines = saved.data.trim().split('\n');
      assert.equal(lines[2], '#notetype:Basic (type in the answer)');
      assert.ok(lines.some(l => l.startsWith('[anki:tts lang=en_US]necessary[/anki:tts]')));
      const fix = lines.find(l => l.endsWith(' fixit') && l.includes('[anki:tts lang=en_US]necessary[/anki:tts]\tnecessary\t'));
      assert.ok(fix && fix.startsWith('<div>Fix this spelling:</div>'), 'fix-it card for a missed word');
      await page.click('#a-close');
      await page.waitForFunction(() => document.activeElement.id === 'wb-anki'); // focus returns to Export to Anki
    });

    await check('phone: tabs sit in one row at the bottom and nothing scrolls sideways', async () => {
      await page.setViewportSize({ width: 360, height: 780 });
      // The end of every page can be scrolled clear of the bottom tab bar.
      for (const tab of ['practice', 'lookup', 'wordbook', 'progress']) {
        await page.click(`#tab-${tab}`);
        await page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
        const m = await page.evaluate(t => { const sec = document.getElementById(t), kids = [...sec.querySelectorAll('*')].filter(e => e.offsetParent); const bottom = Math.max(...kids.map(e => e.getBoundingClientRect().bottom)); return { bottom, tabsTop: document.getElementById('tabs').getBoundingClientRect().top }; }, tab);
        assert.ok(m.bottom <= m.tabsTop + 1, `${tab}: the last content is hidden behind the tab bar (${JSON.stringify(m)})`);
      }
      const ys = await page.$$eval('#tabs button', bs => bs.map(b => Math.round(b.getBoundingClientRect().top)));
      assert.equal(new Set(ys).size, 1, 'one row');
      assert.ok(ys[0] > 700, 'at the bottom');
      for (const tab of ['practice', 'lookup', 'wordbook', 'progress']) {
        await page.click(`#tab-${tab}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), `${tab} is wider than the screen`);
      }
      // The Anki dialog sits above the tab bar and scrolls on its own: its last control and Close can be reached.
      await page.click('#tab-wordbook'); await page.click('#wb-anki');
      for (const id of ['a-preview', 'a-close']) {
        await page.$eval(`#${id}`, e => e.scrollIntoView({ block: 'nearest' }));
        const r = await page.$eval(`#${id}`, e => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, right: b.right, hit: document.elementFromPoint(b.left + 5, b.top + 5)?.closest('dialog')?.id }; });
        assert.ok(r.top >= 0 && r.bottom <= 780 && r.right <= 360 && r.hit === 'ankiDlg', `${id} can be reached at 360 px (${JSON.stringify(r)})`);
      }
      await page.click('#a-close');
    });

    await check('restores a round saved by an older version after a reload', async () => {
      const old = await browser.newPage();
      old.on('pageerror', e => errors.push(e.message));
      await old.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        window.claude = { use: async () => null, hot: { snapshot() {}, ready(cb) { setTimeout(() => cb({ tab: 'practice', session: { words: ['accommodate', 'rhythm'], i: 0, score: 0, missed: [], requeued: {}, phase: 'retype', reviews: 0, fb: '' } }), 0); } } };
      });
      await old.goto(url);
      await old.waitForSelector('#p-study:not([hidden])');
      assert.equal(await old.$$eval('#p-dots i', d => d.length), 2);
      await old.click('#p-hide');
      await old.fill('#p-in', 'accommodate');
      await old.press('#p-in', 'Enter');
      await old.waitForFunction(() => document.getElementById('p-count').textContent === '2 of 2');
      await old.close();
    });

    await check('works as a plain web page with no Claude features', async () => {
      const plain = await browser.newPage();
      plain.on('pageerror', e => errors.push(e.message));
      await plain.goto(url);
      await plain.click('#in-skip');
      await plain.waitForFunction(() => document.getElementById('status').textContent.includes('saved in this browser'));
      assert.match(await text(plain, '#save-text'), /on this device/);
      assert.ok(!(await plain.$eval('#settings', d => d.textContent)).includes('Google Sheet'), 'no Google Sheet settings');
      await plain.waitForSelector('#lookup', { state: 'visible', timeout: 3000 }); // a brand-new user starts on Look up
      await plain.click('#tab-practice');
      await plain.click('#p-go');
      assert.equal(await text(plain, '#p-count'), '1 of 10', 'rounds are 10 words until another size is picked');
      await plain.fill('#p-in', 'zz'); await plain.press('#p-in', 'Enter');
      await plain.close();
    });

    await check('installable app: manifest, icons, and it opens offline', async () => {
      const app = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await app.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.goto(url);
      const man = await pg.evaluate(async () => {
        const href = document.querySelector('link[rel=manifest]')?.href;
        const m = await (await fetch(href)).json();
        const icons = await Promise.all(m.icons.map(async i => (await fetch(new URL(i.src, href))).ok));
        return { name: m.name, display: m.display, icons, maskable: m.icons.some(i => i.purpose === 'maskable') };
      });
      assert.deepEqual(man, { name: 'Letterwise', display: 'standalone', icons: [true, true, true], maskable: true });
      await pg.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('service worker never became ready')), 10000))]));
      await pg.reload(); // now controlled by the service worker
      await pg.waitForFunction(() => !!navigator.serviceWorker.controller);
      await pg.waitForTimeout(300); // let the cache fill
      await app.route('**/index.html', async r => { await new Promise(s => setTimeout(s, 15000)); r.continue().catch(() => {}); });
      const t0 = Date.now();
      await pg.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      assert.ok(Date.now() - t0 < 6000, `a stalled network should fall back to the saved copy quickly (took ${Date.now() - t0} ms)`);
      await app.unroute('**/index.html');
      await app.setOffline(true);
      await pg.reload();
      await pg.click('#in-skip').catch(() => {});
      assert.equal(await text(pg, '.brand'), 'Letterwise');
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'choclate'); await pg.press('#l-guess', 'Enter');
      await pg.waitForFunction(() => document.querySelector('#l-sugg [data-sugg]'));
      assert.equal(await pg.$eval('#l-sugg [data-sugg]', b => b.textContent), 'chocolate', 'dictionary works offline');
      await pg.click('#gear');
      assert.match(await text(pg, '#o-installtext'), /Chrome|Safari|installed|home screen/);
      await app.close();
    });

    await check('backup on one device restores on another', async () => {
      const a = await browser.newContext({ acceptDownloads: true });
      const pa = await a.newPage();
      await pa.addInitScript(() => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })); localStorage.setItem('sb.log', JSON.stringify([{ t: 1766000000000, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters' }])); localStorage.setItem('sb.lookups', JSON.stringify([{ t: 1766000100000, w: 'rhythm', ok: true }, { t: 1766000200000, w: 'liaison', ok: false, mode: 'siri' }])); });
      await pa.goto(url);
      await pa.click('#gear');
      const [dl] = await Promise.all([pa.waitForEvent('download'), pa.click('#o-backup')]);
      const file = await dl.path();
      const b = await browser.newContext();
      const pb = await b.newPage();
      await pb.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pb.goto(url);
      await pb.click('#gear');
      await pb.focus('#o-backup'); await pb.keyboard.press('Tab');
      assert.equal(await pb.evaluate(() => document.activeElement.id), 'o-restorebtn', 'restore is reachable by keyboard');
      await pb.setInputFiles('#o-restore', file);
      await pb.waitForFunction(() => /Restored/.test(document.getElementById('o-datamsg').textContent));
      assert.equal(await text(pb, '#o-datamsg'), 'Restored 1 answer and 2 look-ups.');
      assert.equal(await pb.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups')).find(l => l.w === 'liaison').mode), 'siri', 'Siri look-ups stay Siri look-ups');
      await pb.setInputFiles('#o-restore', file);
      await pb.waitForFunction(() => /Nothing new/.test(document.getElementById('o-datamsg').textContent));
      await pb.click('#o-done');
      assert.equal(await workWords(pb), 'necessary');
      await a.close(); await b.close();
    });

    await check('native shell: a fake iOS adapter drives storage, voice, speech, files and settings', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        // history saved by the web view before the native app existed: should be migrated once
        localStorage.setItem('sb.log', JSON.stringify([{ t: 1766000000000, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters' }]));
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        const calls = window.__native = { store: {}, said: [], files: [], copied: [], haptics: [], opened: [], reminder: null, tips: [] };
        let cb = null;
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => calls.store[k] ?? null, set: async (k, v) => { calls.store[k] = v; }, remove: async k => { delete calls.store[k]; } },
          listen: { available: async () => true, start: async c => { if (window.__denyMic) throw Object.assign(new Error('Speech recognition not allowed'), { code: 'not_granted' }); cb = c; window.__hints = c.hints; c.onState('listening'); setTimeout(() => { c.onFinal(window.__say || ''); c.onState('idle'); }, 20); }, stop: async () => {} },
          speak: async (text) => { calls.said.push(text); },
          saveFile: async (name, text, type) => { calls.files.push({ name, type, size: text.length }); return true; },
          copy: async text => { calls.copied.push(text); return true; },
          haptic: kind => { calls.haptics.push(kind); },
          reminders: { get: async () => ({ enabled: false, hour: 19, minute: 0 }), set: async r => { calls.reminder = r; return window.__deny ? { ok: false, reason: 'not_granted' } : { ok: true }; } },
          support: { products: async () => [{ id: 'tip.small', title: 'Small tip <img src=x onerror="window.__xss=1">', price: '$0.99' }, { id: 'tip.large', title: 'Large tip', price: '$4.99' }], tip: async id => { calls.tips.push(id); return { ok: true }; } },
          openURL: url => { calls.opened.push(url); },
          openSettings: () => { calls.settings = (calls.settings || 0) + 1; },
          wipe: () => { calls.wiped = (calls.wiped || 0) + 1; },
          appVersion: '1.0.0'
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector("main").inert);
      const n = () => pg.evaluate(() => window.__native);
      // migration and storage
      assert.equal(await workWords(pg), 'necessary', 'web-view history migrated');
      assert.equal((await n()).store['sb.migrated'], '1');
      assert.ok((await n()).store['sb.log'].includes('neccesary'));
      assert.ok((await pg.evaluate(() => localStorage.getItem('sb.log')) || '').includes('neccesary'), 'the web view\'s old copy is left as it is');
      // speech for practice words, haptics for answers
      await pg.click('#p-go');
      assert.ok((await n()).said.length >= 1, 'practice word spoken by the adapter');
      await pg.fill('#p-in', 'zzz'); await pg.press('#p-in', 'Enter');
      assert.deepEqual((await n()).haptics.slice(-1), ['wrong']);
      await pg.waitForFunction(() => JSON.parse(window.__native.store['sb.log'] || '[]').length >= 2, null, { timeout: 3000 }); // saves are batched
      await pg.click('#p-end');
      // voice look-up through the adapter
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { window.__say = 'How do you spell rhythm'; });
      await pg.click('#l-mic');
      await pg.waitForFunction(() => document.getElementById('l-word').textContent === 'rhythm');
      await pg.evaluate(() => { window.__say = ''; });
      await pg.click('#l-mic');
      await pg.waitForFunction(() => /Didn't catch that/.test(document.getElementById('l-state').textContent));
      // microphone refused, then allowed in the phone's settings: no restart needed
      await pg.evaluate(() => { window.__denyMic = true; });
      await pg.click('#l-mic');
      await pg.waitForFunction(() => /Microphone not allowed/.test(document.getElementById('l-state').textContent));
      assert.equal(await pg.isDisabled('#l-mic'), false, 'the microphone button stays usable after a refusal');
      // and offers the phone's Settings, where the microphone is allowed
      assert.equal(await pg.isVisible('#l-micsettings'), true);
      await pg.click('#l-micsettings');
      assert.equal(await pg.evaluate(() => window.__native.settings), 1);
      await pg.evaluate(() => { window.__denyMic = false; window.__say = 'rhythm'; document.getElementById('l-word').textContent = ''; });
      await pg.click('#l-mic');
      await pg.waitForFunction(() => document.getElementById('l-word').textContent === 'rhythm');
      assert.equal(await pg.isVisible('#l-micsettings'), false, 'gone once listening works');
      await pg.evaluate(() => { window.__say = ''; });
      const hints = await pg.evaluate(() => window.__hints);
      assert.equal(hints[0], 'how do you spell');
      assert.ok(hints.includes('necessary') && hints.length <= 100, 'recent misses passed as speech hints');
      await pg.click('label:has(#l-quick)');
      await pg.click('#l-copy');
      await pg.waitForFunction(() => document.getElementById('l-copy').textContent === 'Copied');
      assert.deepEqual((await n()).copied, ['rhythm']);
      // files through the adapter
      await pg.click('#gear');
      await pg.click('#o-anki'); await pg.selectOption('#a-which', 'missed'); await pg.click('#a-dl'); await pg.click('#a-close');
      await pg.click('#o-backup');
      const files = (await n()).files;
      assert.deepEqual(files.map(f => f.type), ['text/plain', 'application/json']);
      // native-only settings shown, web-only ones hidden
      assert.equal(await pg.isVisible('#o-installbox'), false, 'no install instructions in the native app');
      assert.equal(await pg.isVisible('#o-hapticsrow'), true);
      assert.equal(await pg.isVisible('#o-remindbox'), true);
      await pg.check('#o-remind');
      await pg.waitForFunction(() => /every day/.test(document.getElementById('o-remindmsg').textContent));
      assert.match(await text(pg, '#o-remindmsg'), /every day at 7:00\sPM/, 'same clock format as the picker');
      const rem = (await n()).reminder;
      assert.deepEqual([rem.enabled, rem.hour, rem.minute], [true, 19, 0]);
      assert.ok(Array.isArray(rem.quiz) && rem.quiz.length > 0, 'questions for the reminder');
      await pg.uncheck('#o-remind');
      await pg.evaluate(() => { window.__deny = true; });
      await pg.click("#o-remind");
      await pg.waitForFunction(() => /Notifications are off/.test(document.getElementById('o-remindmsg').textContent));
      assert.equal(await pg.isChecked('#o-remind'), false);
      // tips: listed, escaped, and thanked
      assert.equal(await text(pg, '#o-supporttitle'), 'Tip the developer');
      assert.equal(await pg.$$eval('#o-supportbtns button', b => b.length), 2);
      assert.equal(await pg.evaluate(() => window.__xss), undefined, 'product titles are text, not HTML');
      await pg.click('#o-supportbtns button >> nth=1');
      await pg.waitForFunction(() => /Thank you/.test(document.getElementById('o-supportmsg').textContent));
      assert.deepEqual((await n()).tips, ['tip.large']);
      // help pages open outside the web view
      await pg.click('#o-links [data-page="privacy.html"]');
      assert.deepEqual((await n()).opened, ['https://rickychangster.github.io/letterwise/privacy.html']);
      assert.match(await text(pg, '#o-about'), /^Letterwise for iOS 1\.0\.0 \(core [\d.]+\)/);
      // delete everything
      await pg.click('#o-wipe'); await pg.click('#o-wipeyes');
      await pg.waitForFunction(() => window.__native.store['sb.log'] === undefined, null, { timeout: 3000 });
      await pg.waitForFunction(() => !document.getElementById('o-remind').checked, null, { timeout: 3000 }); // open Settings shows the reminder off
      assert.equal(await text(pg, '#o-remindmsg'), '', 'no leftover reminder message');
      assert.match(await text(pg, '#o-datamsg'), /deleted/);
      assert.equal((await n()).wiped, 1, 'shell told to remove its own data');
      assert.equal(await pg.evaluate(() => navigator.serviceWorker.getRegistrations().then(r => r.length)), 0, 'no service worker in the native app');
      await ctx.close();
    });

    await check('a reinstall whose history comes back from iCloud skips the introduction', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        const s = {};
        const copy = JSON.stringify({ app: 'letterwise', version: 1, log: [{ t: 1766000000000, w: 'rhythm', typed: 'rythm', ok: false, type: 'Silent / missing letter' }], lookups: [] });
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => s[k] ?? null, set: async (k, v) => { s[k] = v; } },
          // a slow read, so the introduction is already open when the history arrives
          cloud: { name: 'iCloud', available: async () => true, account: async () => 'acct-1', read: () => new Promise(r => setTimeout(() => r({ text: copy, others: [], stamp: copy }), 400)), write: async t => ({ stamp: t }), remove: async () => {} }
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => document.getElementById('intro').open);
      await pg.waitForFunction(() => !document.getElementById('intro').open, null, { timeout: 5000 });
      assert.equal(await pg.isVisible('#cloudnote'), true);
      assert.match(await text(pg, '#cloudnote-msg'), /Welcome back\. Your history came back from iCloud\./);
      await ctx.close();
    });

    await check('device text size and the iCloud copy: merged in, saved back, removed on Delete everything', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        localStorage.setItem('sb.log', JSON.stringify([{ t: 1766000000000, w: 'rhythm', typed: 'rythm', ok: false, type: 'Silent / missing letter' }, { t: 1766050000000, w: 'believe', typed: 'belive', ok: false, type: 'Silent / missing letter' }]));
        const s = window.__s = {};
        // a backup another iPhone saved to iCloud: one answer this one doesn't have, one it does
        window.__cloud = JSON.stringify({ app: 'letterwise', version: 1, log: [{ t: 1766000000000, w: 'rhythm', typed: 'rythm', ok: false, type: 'Silent / missing letter' }, { t: 1766100000000, w: 'separate', typed: 'seperate', ok: false, type: 'Vowel sounds', from: 'reminder' }], lookups: [{ t: 1766100005000, w: 'liaison', ok: false, mode: 'siri' }] });
        window.__ts = 1.5; window.__removed = 0; window.__writes = 0;
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => s[k] ?? null, set: async (k, v) => { s[k] = v; } },
          textScale: () => window.__ts,
          cloud: { name: 'iCloud', available: async () => window.__cloudOn !== false, account: async () => window.__acct || 'acct-1', read: async () => { window.__reads = (window.__reads || 0) + 1; if (window.__readFails) throw new Error('offline'); return { text: window.__cloud, others: window.__others || [], stamp: window.__cloud ?? '' }; }, write: async (text, o) => { if (o?.ifStamp != null && o.ifStamp !== (window.__cloud ?? '')) throw Object.assign(new Error('changed since read'), { code: 'CHANGED' }); window.__cloud = text; window.__writes++; window.__resolved = (window.__resolved || 0) + (o?.resolveConflicts?.length || 0); return { stamp: text }; }, remove: async () => { window.__removeTries = (window.__removeTries || 0) + 1; if (window.__removeFails) throw new Error('unreachable'); window.__cloud = null; window.__removed++; } }
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      // text size follows the device: 17px x 1.5
      await pg.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '25.5px');
      // the other device's answer and look-up are merged in, and the merged copy saved back
      await pg.waitForFunction(() => window.__writes > 0);
      const saved = await pg.evaluate(() => JSON.parse(window.__cloud));
      assert.deepEqual(saved.log.map(r => r.w), ['rhythm', 'believe', 'separate'], 'merged without duplicates, in time order, with this phone\'s own answer saved back');
      assert.equal(saved.log[2].from, 'reminder', 'where an answer came from is kept');
      assert.deepEqual(saved.lookups.map(l => [l.w, l.mode]), [['liaison', 'siri']]);
      assert.match(await workWords(pg), /separate/);
      // Settings: both switches, on by default
      await pg.click('#gear');
      assert.equal(await pg.isChecked('#o-system'), true);
      assert.equal(await pg.isChecked('#o-cloud'), true);
      assert.match(await text(pg, '#o-cloudbox'), /Keep a copy in iCloud.*Last saved to iCloud/);
      await pg.uncheck('#o-system');
      assert.equal(await pg.evaluate(() => getComputedStyle(document.documentElement).fontSize), '17px');
      await pg.check('#o-system');
      // the device's size is capped so the layout holds
      await pg.evaluate(() => { window.__ts = 3; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '40.8px');
      await pg.evaluate(() => { window.__ts = 1; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '17px');
      // a one-time note says the copy exists
      await pg.click('#o-done');
      assert.equal(await pg.isVisible('#cloudnote'), true);
      await pg.click('#cloudnote-ok');
      assert.equal(await pg.isVisible('#cloudnote'), false);
      // the header's saving details name the iCloud copy too (#15)
      await pg.click('#save');
      assert.equal(await text(pg, '#sv-where'), 'This device and iCloud');
      assert.match(await text(pg, '#sv-cloud'), /^The copy in iCloud was last saved /);
      assert.notEqual(await text(pg, '#sv-last'), 'Not yet', 'history already here counts as saved');
      await pg.click('#sv-close');
      await pg.evaluate(() => { window.__cloudOn = false; document.dispatchEvent(new Event('visibilitychange')); }); await pg.waitForTimeout(300); // back to the front: iCloud is checked again
      await pg.click('#save');
      assert.equal(await text(pg, '#sv-where'), 'This device', 'iCloud off: no claim about a copy there');
      assert.equal(await pg.isVisible('#sv-cloud'), false);
      await pg.click('#sv-close');
      await pg.evaluate(() => { window.__cloudOn = true; document.dispatchEvent(new Event('visibilitychange')); }); await pg.waitForTimeout(300);
      // a failed read never leads to a write
      const w0 = await pg.evaluate(() => window.__writes);
      await pg.evaluate(() => { window.__readFails = true; window.__cloud = 'untouched'; });
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__cloud), 'untouched');
      assert.equal(await pg.evaluate(() => window.__writes), w0);
      await pg.click('#gear');
      assert.match(await text(pg, '#o-cloudmsg'), /Couldn't reach iCloud/);
      await pg.click('#o-done');
      // a copy from a newer version is left alone
      const newer = JSON.stringify({ app: 'letterwise', version: 2, log: [], lookups: [], extra: 'future' });
      await pg.evaluate(n => { window.__readFails = false; window.__cloud = n; }, newer);
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__cloud), newer);
      // conflicting copies are merged, then resolved in the same write
      await pg.evaluate(() => { window.__cloud = JSON.stringify({ app: 'letterwise', version: 1, log: [], lookups: [] }); window.__others = [{ id: 'v1', text: JSON.stringify({ app: 'letterwise', version: 1, log: [{ t: 1766200000000, w: 'weird', typed: 'wierd', ok: false, type: 'ie / ei' }], lookups: [] }) }]; });
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__resolved), 1);
      assert.ok(await pg.evaluate(() => JSON.parse(window.__cloud).log.some(r => r.w === 'weird')), 'the conflicting copy was folded in');
      await pg.evaluate(() => { window.__others = []; });
      // nothing new either way: no write
      const w1 = await pg.evaluate(() => window.__writes);
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__writes), w1);
      // a look-up typed back on another device is marked here too, and the two settle (no write war)
      await pg.evaluate(() => { const d = JSON.parse(window.__cloud); d.lookups[0].ok = true; window.__cloud = JSON.stringify(d); });
      await pg.evaluate(() => cloudSync(true));
      await pg.waitForFunction(() => JSON.parse(window.__s['sb.lookups'] || '[]')[0]?.ok === true);
      assert.equal(await pg.evaluate(() => window.__writes), w1, 'nothing to write back');
      // leaving the app soon after a read writes straight away (no second read) ...
      await pg.evaluate(() => cloudSync(true));
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'liaison'); await pg.press('#l-guess', 'Enter'); await pg.waitForFunction(w => !document.getElementById('l-result').hidden && document.getElementById('l-word').textContent === w, 'liaison'); await pg.fill('#l-guess', 'rhythm'); await pg.press('#l-guess', 'Enter'); await pg.waitForFunction(w => !document.getElementById('l-result').hidden && document.getElementById('l-word').textContent === w, 'rhythm'); // showing the next records it
      await pg.waitForFunction(() => (window.__s['sb.lookups'] || '').includes('liaison'));
      let reads = await pg.evaluate(() => window.__reads);
      await pg.evaluate(() => cloudSave(false));
      assert.equal(await pg.evaluate(() => window.__reads), reads, 'no read needed');
      assert.ok(await pg.evaluate(() => window.__cloud.includes('liaison')));
      // ... but only if the copy hasn't changed since; otherwise it reads and merges first (round 4: findings 1, 2)
      await pg.fill('#l-guess', 'privilege'); await pg.press('#l-guess', 'Enter'); await pg.waitForFunction(w => !document.getElementById('l-result').hidden && document.getElementById('l-word').textContent === w, 'privilege'); await pg.fill('#l-guess', 'separate'); await pg.press('#l-guess', 'Enter'); await pg.waitForFunction(w => !document.getElementById('l-result').hidden && document.getElementById('l-word').textContent === w, 'separate'); // showing the next records it
      await pg.waitForFunction(() => (window.__s['sb.lookups'] || '').includes('privilege'));
      await pg.evaluate(() => { const d = JSON.parse(window.__cloud); d.log.push({ t: 1766250000000, w: 'other', typed: 'othr', ok: false, type: 'Silent / missing letter' }); window.__cloud = JSON.stringify(d); });
      reads = await pg.evaluate(() => window.__reads);
      await pg.evaluate(() => cloudSave(false));
      assert.equal(await pg.evaluate(() => window.__reads), reads + 1, 'read again because the copy changed');
      const merged = await pg.evaluate(() => JSON.parse(window.__cloud));
      assert.ok(merged.log.some(r => r.w === 'other') && merged.lookups.some(l => l.w === 'privilege'), "another device's answer is kept");
      await pg.click('#tab-practice');
      // a save on leaving reads first: what another device added meanwhile is kept
      await pg.evaluate(() => { const d = JSON.parse(window.__cloud); d.log.push({ t: 1766300000000, w: 'receive', typed: 'recieve', ok: false, type: 'ie / ei' }); window.__cloud = JSON.stringify(d); });
      await pg.click('#gear'); await pg.click('#o-done'); // (any local change works; add one through the page)
      await pg.evaluate(() => { const d = JSON.parse(window.__cloud); d.log = d.log.filter(r => r.w !== 'believe'); window.__cloud = JSON.stringify(d); });
      await pg.evaluate(() => cloudSave(true));
      const both = await pg.evaluate(() => JSON.parse(window.__cloud).log.map(r => r.w));
      assert.ok(both.includes('receive') && both.includes('believe'), 'both devices\' answers kept');
      // a different iCloud account pauses the copy
      await pg.evaluate(() => { window.__acct = 'acct-2'; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.click('#gear');
      await pg.waitForFunction(() => !document.getElementById('o-cloud').checked);
      assert.match(await text(pg, '#o-cloudmsg'), /different iCloud account/);
      // paused for another account: no "Delete the copy there", which couldn't work (round 5: finding 4)
      assert.equal(await pg.isVisible('#o-clouddel'), false);
      // turning it on again uses this account; turned off in it, the delete button is offered
      await pg.check('#o-cloud');
      await pg.uncheck('#o-cloud');
      assert.equal(await pg.isVisible('#o-clouddel'), true);
      await pg.check('#o-cloud');
      await pg.waitForFunction(() => (window.__s['sb.opts'] || '').includes('"cloudAccount":"acct-2"'), null, { timeout: 3000 });
      // Delete everything removes the iCloud copy, so it can't merge everything back; the switch stays as chosen
      await pg.click('#o-wipe');
      assert.match(await text(pg, '#o-wipetext'), /and the copy in iCloud.*Other devices/);
      await pg.click('#o-wipeyes');
      await pg.waitForFunction(() => window.__removed === 1);
      assert.equal(await pg.evaluate(() => window.__cloud), null);
      assert.equal(await pg.isChecked('#o-cloud'), true, 'Delete everything keeps the iCloud choice');
      await pg.waitForFunction(() => /and its copy in iCloud was deleted/.test(document.getElementById('o-datamsg').textContent));
      // an empty history is never written; leaving the app after a wipe doesn't jam the queue (round 2: N1)
      const w2 = await pg.evaluate(() => window.__writes);
      await pg.evaluate(() => cloudSave(true));
      assert.equal(await pg.evaluate(() => window.__writes), w2);
      await pg.evaluate(() => { window.__cloud = JSON.stringify({ app: 'letterwise', version: 1, log: [{ t: 1766400000000, w: 'weird', typed: 'wierd', ok: false, type: 'ie / ei' }], lookups: [] }); });
      await pg.evaluate(() => Promise.race([cloudSync(true), new Promise((_, no) => setTimeout(() => no(new Error('the iCloud queue is stuck')), 3000))]));
      await pg.waitForFunction(() => JSON.parse(window.__s['sb.log'] || '[]').length === 1, null, { timeout: 3000 }); // the queue still runs after a wipe
      // a delete that can't reach iCloud is remembered, and nothing is merged back until it goes through (N2)
      await pg.evaluate(() => { window.__removeFails = true; });
      await pg.click('#o-wipe'); await pg.click('#o-wipeyes');
      await pg.waitForFunction(() => /couldn't be reached/.test(document.getElementById('o-datamsg').textContent));
      await pg.waitForFunction(() => !window.__s['sb.log']); // the wipe has reached storage
      await pg.evaluate(() => cloudSync(true));
      await pg.waitForTimeout(600); // any merge would have been written by now
      assert.equal(await pg.evaluate(() => JSON.parse(window.__s['sb.log'] || '[]').length), 0, 'not merged back while the delete is pending');
      await pg.evaluate(() => { window.__removeFails = false; });
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__cloud), null, 'the pending delete went through first');
      await pg.waitForTimeout(600);
      assert.equal(await pg.evaluate(() => JSON.parse(window.__s['sb.log'] || '[]').length), 0);
      // a remembered delete belongs to its account: another account's copy is never deleted (round 3: R3-1)
      const other = JSON.stringify({ app: 'letterwise', version: 1, log: [{ t: 1766500000000, w: 'weird', typed: 'wierd', ok: false, type: 'ie / ei' }], lookups: [] });
      await pg.evaluate(() => { window.__removeFails = true; window.__cloud = 'acct-2 copy'; });
      await pg.click('#o-wipe'); await pg.click('#o-wipeyes');
      await pg.waitForFunction(() => /couldn't be reached/.test(document.getElementById('o-datamsg').textContent));
      await pg.evaluate(o => { window.__acct = 'acct-3'; window.__cloud = o; document.dispatchEvent(new Event('visibilitychange')); }, other);
      await pg.waitForFunction(() => !document.getElementById('o-cloud').checked);
      await pg.check('#o-cloud');
      const tries = await pg.evaluate(() => window.__removeTries);
      await pg.evaluate(() => cloudSync(true));
      assert.equal(await pg.evaluate(() => window.__removeTries), tries, 'no delete attempted in the other account');
      assert.equal(await pg.evaluate(() => window.__cloud), other, "the other account's copy is kept");
      // it can't tell another account from the same one under a new id, so it waits for the person (round 4: 4b)
      assert.equal(await pg.evaluate(() => JSON.parse(window.__s['sb.log'] || '[]').length), 0, 'not merged while unconfirmed');
      assert.match(await text(pg, '#o-cloudmsg'), /hasn't yet deleted the copy in the iCloud account you used before/);
      assert.equal(await text(pg, '#o-cloudforget'), 'Continue');
      await pg.click('#o-cloudforget');
      await pg.waitForFunction(() => (window.__s['sb.log'] || '').includes('wierd'), null, { timeout: 3000 }); // then used as normal
      assert.equal(await pg.evaluate(() => window.__removeTries), tries, 'still no delete in this account');
      // Delete everything while paused for another account deletes nothing there (round 4: finding 3)
      await pg.evaluate(() => { window.__removeFails = false; window.__acct = 'acct-4'; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.waitForFunction(() => !document.getElementById('o-cloud').checked);
      const before = await pg.evaluate(() => window.__removeTries);
      await pg.click('#o-wipe');
      assert.doesNotMatch(await text(pg, '#o-wipetext'), /and the copy in iCloud/);
      await pg.click('#o-wipeyes');
      assert.match(await text(pg, '#o-datamsg'), /account you used before/);
      await pg.waitForTimeout(300);
      assert.equal(await pg.evaluate(() => window.__removeTries), before, "the signed-in account's copy isn't touched");
      assert.equal(await pg.evaluate(() => window.__cloud), other);
      // using this account after "Continue" doesn't cancel the earlier account's delete (round 5: findings 1, 2)
      await pg.check('#o-cloud');
      await pg.waitForFunction(() => /hasn't yet deleted/.test(document.getElementById('o-cloudmsg').textContent));
      assert.equal(await pg.isVisible('#o-clouddel'), false);
      await pg.click('#o-cloudforget');
      await pg.waitForTimeout(300);
      const pend = () => pg.evaluate(() => JSON.parse(window.__s['sb.opts'] || '{}').cloudDeletePending);
      assert.deepEqual(await pend(), ['acct-2', 'acct-3'], 'each earlier account still remembered');
      const t0 = await pg.evaluate(() => window.__removeTries);
      await pg.evaluate(() => { window.__acct = 'acct-3'; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.waitForFunction(n => window.__removeTries === n + 1, t0); // owed delete runs as soon as the account is back
      await pg.waitForFunction(() => window.__cloud === null);
      await pg.waitForFunction(() => !document.getElementById('o-cloud').checked);
      await pg.check('#o-cloud'); // (this device's history is then saved to this account again, as it should be)
      await pg.waitForTimeout(300);
      assert.deepEqual(await pend(), ['acct-2'], 'cleared only for the account whose copy is gone');
      // a delete owed to an account runs when it's signed in again, even with the switch off (round 6: finding 1)
      await pg.uncheck('#o-cloud');
      await pg.evaluate(() => { window.__cloud = 'acct-2 copy, still there'; window.__acct = 'acct-2'; document.dispatchEvent(new Event('visibilitychange')); });
      await pg.waitForFunction(() => window.__cloud === null);
      await pg.waitForTimeout(300);
      assert.deepEqual(await pend(), [], 'nothing owed any more');
      assert.equal(await pg.isChecked('#o-cloud'), false, 'the switch stays as the person set it');
      assert.doesNotMatch(await text(pg, '#o-cloudmsg'), /different iCloud account/, 'no stale note (round 6: finding 3)');
      await ctx.close();
    });

    await check('reminder questions: past misspellings and gaps, never the word; answers become practice', async () => {
      const ctx = await browser.newContext();
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        localStorage.setItem('sb.log', JSON.stringify([{ t: Date.now() - 864e5, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters' }, { t: Date.now() - 1000, w: 'rhythm', typed: 'zzz', ok: false, type: 'Other' }, { t: Date.now() - 950, w: 'necessary', typed: 'qq', ok: false, type: 'Other' }, { t: Date.now() - 900, w: 'separate', typed: 'sep arate', ok: false, type: 'Other' }]));
        const s = window.__s = {}, q = [];
        window.__sets = []; window.__q = q;
        let ping = null; window.__ping = () => ping();
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => s[k] ?? localStorage.getItem(k), set: async (k, v) => { s[k] = v; }, remove: async k => { delete s[k]; } },
          reminders: { get: async () => ({ enabled: true, hour: 8, minute: 30 }), set: async r => { window.__sets.push(r); return { ok: true }; } },
          actions: { take: async () => q.splice(0), onPending: cb => { ping = cb; } }
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.waitForFunction(() => window.__sets.length === 1);
      const set = await pg.evaluate(() => window.__sets[0]);
      assert.deepEqual([set.enabled, set.hour, set.minute], [true, 8, 30], 'refreshed with the saved time');
      assert.ok(set.quiz.length > 5 && set.quiz.length <= 30);
      assert.match(set.quiz[0].ask, /^Fill in the gaps: [a-z_]+$/); assert.ok(await pg.evaluate(w => stats()[w]?.miss > 0, set.quiz[0].answer), 'a missed word first, without the misspelling on the lock screen');
      assert.ok(!set.quiz.some(qz => /zzz|sep arate/.test(qz.ask)), 'wild guesses and odd input are not questions');
      for (const qz of set.quiz) assert.ok(!qz.ask.toLowerCase().includes(qz.answer.toLowerCase()), `question gives the word away: ${qz.ask}`);
      assert.ok(set.quiz.slice(1).every(qz => /^Fill in the gaps: [a-z'-]*_+/i.test(qz.ask)));
      // answers typed into the reminder
      await pg.click('#tab-wordbook'); // an open Wordbook updates live
      await pg.evaluate(() => { window.__q.push({ type: 'answered', word: 'necessary', typed: 'Necessary ', t: Date.now() - 1000 }, { type: 'answered', word: 'rhythm', typed: 'rythm' }, { type: 'answered', word: '<b>', typed: 'x' }, { type: 'answered', word: 'separate', typed: '' }, { type: 'answered', word: "o'clock", typed: 'o\u2019clock' }); window.__ping(); });
      await pg.waitForFunction(() => document.getElementById('wb-work').textContent.includes('rhythm'));
      await pg.waitForFunction(() => (window.__s['sb.log'] || '').includes('rythm'), null, { timeout: 3000 });
      const rec = (await pg.evaluate(() => JSON.parse(window.__s['sb.log']))).filter(r => r.from === 'reminder').map(r => [r.w, r.typed, r.ok, r.type]);
      assert.deepEqual(rec, [['necessary', 'Necessary', true, ''], ['rhythm', 'rythm', false, 'Silent / missing letter'], ["o'clock", 'o\u2019clock', true, '']], 'right and wrong answers recorded (curly apostrophes match); empty answers and junk ignored');
      assert.equal(await pg.evaluate(() => stats().necessary.box), 0, 'a right answer from a reminder (maybe autocorrected) does not move the word on');
      assert.equal(set.clearDelivered, undefined, 'an ordinary refresh leaves reminders already showing');
      // a removal: reminders already showing are cleared, even when the questions ahead don't change (#7 follow-up)
      const n0 = await pg.evaluate(() => window.__sets.length);
      await pg.evaluate(() => removeHistory({ words: ['zeitgeist'], scope: 'lookups' }));
      await pg.waitForFunction(n => window.__sets.length > n, n0);
      assert.equal(await pg.evaluate(() => window.__sets.at(-1).clearDelivered), true);
      await ctx.close();
    });

    await check('voices: best ones first, the choice reaches the shell, words spelled out letter by letter', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        const s = {};
        window.__said = [];
        window.__voices = [
          { id: 'compact.samantha', name: 'Samantha', lang: 'en-US', quality: 'default' },
          { id: 'fr.thomas', name: 'Thomas', lang: 'fr-FR', quality: 'premium' },
          { id: 'premium.zoe', name: 'Zoe', lang: 'en-US', quality: 'premium' },
          { id: 'enhanced.daniel', name: 'Daniel <b>', lang: 'en-GB', quality: 'enhanced' },
          { id: 7, name: 'Broken', lang: 'en-US' }
        ];
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => s[k] ?? null, set: async (k, v) => { s[k] = v; } },
          speak: async (text, o) => { window.__said.push({ text, voice: o?.voice }); },
          voices: async () => window.__voices,
          voiceHelp: 'Download better voices in Settings.'
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#gear');
      await pg.waitForFunction(() => document.querySelectorAll('#o-which option').length > 1);
      const names = await pg.$$eval('#o-which option', o => o.map(x => x.textContent));
      assert.deepEqual(names.slice(0, 2), ['Best available', 'Zoe (Premium, United States)'], 'premium first, English only');
      assert.equal(names.length, 4, 'non-English and malformed voices left out');
      assert.match(names[2], /^Daniel <b> \(Enhanced, United Kingdom\)$/, 'names are text');
      assert.equal(await pg.isVisible('#o-voicehelp'), false, 'no download hint when a Premium voice exists');
      // quality and region said once: iPhone's own "(Premium)" in the name; Android's region names and codes
      assert.deepEqual(await pg.evaluate(() => [...voiceLabels([
        { id: 'a', name: 'Zoe (Premium)', lang: 'en-US', quality: 'premium' },
        { id: 'b', name: 'English (United States) IOB', lang: 'en-US', quality: 'premium' },
        { id: 'c', name: 'English (United States) SFG', lang: 'en-US', quality: 'enhanced' },
        { id: 'd', name: 'English (United Kingdom) GBD', lang: 'en-GB', quality: 'default' }
      ]).values()]), ['Zoe (Premium, United States)', 'English (United States), voice 1 (Premium)', 'English (United States), voice 2 (Enhanced)', 'English (United Kingdom)']);
      // the letter-spacing slider speaks words, and the font menu's names are short
      assert.equal(await pg.getAttribute('#o-ls', 'aria-valuetext'), 'Slight');
      await pg.fill('#o-ls', '0.16');
      assert.equal(await pg.getAttribute('#o-ls', 'aria-valuetext'), 'Wide');
      await pg.fill('#o-ls', '0.04');
      assert.deepEqual(await pg.$$eval('#o-font option', o => o.map(x => x.textContent)), ['Lexend Deca', 'Atkinson Hyperlegible']);
      await pg.selectOption('#o-which', 'enhanced.daniel');
      await pg.waitForFunction(() => window.__said.length === 1);
      assert.deepEqual(await pg.evaluate(() => window.__said[0]), { text: 'necessary', voice: 'enhanced.daniel' }, 'sample in the chosen voice');
      await pg.click('#o-done');
      // spelling out in Look up uses the chosen voice
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'nesesary'); await pg.press('#l-guess', 'Enter');
      await pg.click('#l-sugg [data-sugg="necessary"]');
      await pg.click('#l-spell');
      await pg.waitForFunction(() => window.__said.length === 2);
      assert.deepEqual(await pg.evaluate(() => window.__said[1]), { text: 'N. E. C. E. double S. A. R. Y.', voice: 'enhanced.daniel' });
      // a voice removed from the device: back to "Best available", and the hint shows when only basic voices remain
      await pg.evaluate(() => { window.__voices = [{ id: 'compact.samantha', name: 'Samantha', lang: 'en-US', quality: 'default' }, { id: 'compact.fred', name: 'Fred', lang: 'en-US', quality: 'default' }]; });
      await pg.click('#gear');
      await pg.waitForFunction(() => document.querySelectorAll('#o-which option').length === 3);
      assert.equal(await pg.$eval('#o-which', s => s.value), '');
      assert.equal(await text(pg, '#o-voicehelp'), 'Download better voices in Settings.');
      await pg.click('#o-done');
      // apostrophes, hyphens and phrases
      assert.equal(await pg.evaluate(() => spellOutText("o'clock")), "O. apostrophe. C. L. O. C. K.");
      assert.equal(await pg.evaluate(() => spellOutText('a lot')), 'A. Next word: L. O. T.');
      assert.equal(await pg.evaluate(() => spellOutText('4th')), '4. T. H.', 'digits spoken');
      assert.equal(await pg.evaluate(() => spellOutText('  ') + '|' + spellOutText('😀')), '|', 'nothing to say');
      assert.equal(await pg.evaluate(() => spellOutText('cafe\u0301')), 'C. A. F. É.', 'decomposed accents joined');
      assert.equal(await pg.evaluate(() => spellOutText('straße')), 'S. T. R. A. ß. E.');
      // an Enhanced voice is enough to hide the download hint
      await pg.evaluate(() => { window.__voices = [{ id: 'compact.samantha', name: 'Samantha', lang: 'en-US', quality: 'default' }, { id: 'enhanced.evan', name: 'Evan', lang: 'en-US', quality: 'enhanced' }]; });
      await pg.click('#gear');
      await pg.waitForFunction(() => [...document.querySelectorAll('#o-which option')].some(o => o.value === 'enhanced.evan'));
      assert.equal(await pg.isVisible('#o-voicehelp'), false);
      await pg.click('#o-done');
      await ctx.close();
    });

    await check('native shell: actions from Siri and the Home Screen open the right place', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        const s = window.__s = {}, q = window.__queue = [{ type: 'looked-up', word: 'Rhythm ', t: Date.now() - 6e4 }, { type: 'bogus' }, null, { type: 'looked-up', word: 7 }, { type: 'shared', word: 'liaison', t: Date.now() - 3e4 }];
        let ping = null;
        window.__ping = () => ping();
        window.__listens = 0;
        window.LetterwisePlatform = {
          api: 1, name: 'ios',
          storage: { get: async k => s[k] ?? null, set: async (k, v) => { s[k] = v; } },
          listen: { available: async () => true, start: async c => { window.__listens++; c.onState('listening'); }, stop: async () => {} },
          speak: async () => {},
          actions: { take: async () => q.splice(0), onPending: cb => { ping = cb; } }
        };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.waitForFunction(() => window.__queue.length === 0);
      // the Siri look-up was recorded; junk was ignored
      await pg.click('#tab-lookup');
      await pg.waitForFunction(() => /Rhythm/.test(document.getElementById('l-recent').textContent));
      await pg.waitForFunction(() => (window.__s['sb.lookups'] || '').includes('liaison'));
      const saved = await pg.evaluate(() => JSON.parse(window.__s['sb.lookups']));
      assert.deepEqual(saved.map(l => [l.w, l.mode, l.ok]), [['Rhythm', 'siri', false], ['liaison', 'shared', false]], 'a Siri look-up and a shared word saved; junk ignored');
      // a shared misspelling isn't saved as a look-up: Look up offers the real spelling instead
      await pg.click('#tab-progress');
      await pg.evaluate(() => { window.__queue.push({ type: 'shared', word: 'definately', t: Date.now() - 1000 }, { type: 'shared', word: 'seperate', t: Date.now() - 900 }); window.__ping(); });
      await pg.waitForFunction(() => /definately" isn't in Letterwise's word list/.test(document.getElementById('l-sugg').textContent));
      assert.equal(await pg.isVisible('#lookup'), true, 'Look up opens');
      assert.match(await text(pg, '#l-sugg'), /Also not added: seperate/);
      assert.ok((await pg.$$eval('#l-sugg [data-sugg]', b => b.map(x => x.textContent))).includes('definitely'), 'the real spelling is offered');
      assert.equal(await pg.evaluate(() => (window.__s['sb.lookups'] || '').includes('definately')), false, 'not saved');
      // a look-up action shows the word
      await pg.evaluate(() => { window.__queue.push({ type: 'lookup', word: 'how do you spell necessary' }); window.__ping(); });
      await pg.waitForFunction(() => document.getElementById('l-word').textContent === 'necessary');
      // a look-up recorded early (leaving for Settings) is corrected when the word is then typed back
      await pg.click('label:has(#l-learn)');
      await pg.click('#gear'); await pg.click('#o-done');
      await pg.fill('#l-in', 'necessary'); await pg.press('#l-in', 'Enter');
      await pg.waitForFunction(() => { const l = JSON.parse(window.__s['sb.lookups'] || '[]'); return l.length === 3 && l.some(x => x.w === 'necessary' && x.ok); }, null, { timeout: 3000 });
      // listen opens Look up and starts the microphone, even from another tab with Settings open
      await pg.click('#tab-progress'); await pg.click('#gear');
      await pg.evaluate(() => { window.__queue.push({ type: 'listen' }); window.__ping(); });
      await pg.waitForFunction(() => window.__listens === 1);
      assert.equal(await pg.isVisible('#lookup'), true);
      assert.equal(await pg.evaluate(() => document.getElementById('settings').open), false);
      // practice starts a round once, and a second practice action keeps the same round
      await pg.evaluate(() => { window.__queue.push({ type: 'practice' }); window.__ping(); });
      await pg.waitForFunction(() => !document.getElementById('p-run').hidden);
      const first = await text(pg, '#p-count');
      await pg.evaluate(() => { window.__queue.push({ type: 'practice' }); window.__ping(); });
      await pg.waitForTimeout(100);
      assert.equal(await text(pg, '#p-count'), first);
      // a misspelling already in the history (as an older version saved shared words) is never suggested by Find
      await pg.evaluate(() => { window.__queue.push({ type: 'looked-up', word: 'definately', t: Date.now() - 5000 }); window.__ping(); });
      await pg.waitForFunction(() => (window.__s['sb.lookups'] || '').includes('definately'));
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'definately'); await pg.press('#l-guess', 'Enter');
      const offered = await pg.$$eval('#l-sugg [data-sugg]', b => b.map(x => x.textContent));
      assert.ok(offered.includes('definitely') && !offered.includes('definately'), `Find offers ${offered}`);
      await ctx.close();
    });

    await check('native shell: no native voice input means no microphone; failed native speech falls back', async () => {
      const ctx = await browser.newContext();
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        window.__browserSaid = [];
        if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__browserSaid.push(u.text);
        window.webkitSpeechRecognition = function () { throw new Error('the web view version must not be used'); };
        window.LetterwisePlatform = { api: 1, name: 'ios', listen: { available: async () => false, start() {}, stop() {} }, speak: async () => { throw new Error('voice unavailable'); } };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#tab-lookup');
      await pg.waitForFunction(() => /not available on this device/.test(document.getElementById('l-state').textContent));
      assert.equal(await pg.isDisabled('#l-mic'), true);
      await pg.click('#tab-practice'); await pg.click('#p-go');
      await pg.waitForFunction(() => window.__browserSaid.length > 0, null, { timeout: 5000 });
      await ctx.close();
    });

    await check('native shell: an adapter for another contract version is ignored safely', async () => {
      const ctx = await browser.newContext();
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(e.message));
      const warnings = []; pg.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        window.LetterwisePlatform = { api: 99, storage: { get: () => { throw new Error('should not be called'); }, set() {} }, reminders: { get() {}, set() {} } };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector("main").inert);
      assert.ok(warnings.some(w => /contract 99/.test(w)));
      await pg.click('#p-go'); await pg.fill('#p-in', 'zzz'); await pg.press('#p-in', 'Enter');
      assert.ok(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')).length === 1), 'falls back to browser storage');
      await pg.click('#gear');
      assert.equal(await pg.isVisible('#o-remindbox'), false);
      await ctx.close();
    });

    await check('native shell: storage failures never lose or overwrite history', async () => {
      // 1. Saved data can't be read: the app must not start "empty" (a later save would overwrite real history).
      let ctx = await browser.newContext(); let pg = await ctx.newPage();
      await pg.addInitScript(() => { window.__writes = 0; window.LetterwisePlatform = { api: 1, storage: { get: async () => { throw new Error('bridge down'); }, set: async () => { window.__writes++; } } }; });
      await pg.goto(url);
      await pg.waitForSelector('#startfail', { timeout: 12000 });
      assert.equal(await pg.evaluate(() => window.__writes), 0, 'nothing written');
      assert.equal(await pg.evaluate(() => document.querySelector('main').inert), true, 'app stays closed');
      await ctx.close();
      // 2. A slow save must never land after a newer one.
      ctx = await browser.newContext(); pg = await ctx.newPage();
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        const s = window.__s = {}; let first = true;
        window.LetterwisePlatform = { api: 1, storage: { get: async k => s[k] ?? null, set: (k, v) => new Promise(r => { const slow = k === 'sb.log' && first; if (k === 'sb.log') first = false; setTimeout(() => { s[k] = v; r(); }, slow ? 500 : 0); }) } };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#p-go'); await pg.fill('#p-in', 'zz1'); await pg.press('#p-in', 'Enter');
      await pg.waitForTimeout(250); // first save is now in flight (slow)
      await pg.click('#p-end'); await pg.click('#p-again'); await pg.fill('#p-in', 'zz2'); await pg.press('#p-in', 'Enter');
      await pg.waitForTimeout(1200);
      assert.equal(await pg.evaluate(() => JSON.parse(window.__s['sb.log']).length), 2, 'both answers kept');
      await ctx.close();
      // 3. A failed save is shown, and stays shown while other saves succeed.
      ctx = await browser.newContext(); pg = await ctx.newPage();
      await pg.addInitScript(() => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })); window.LetterwisePlatform = { api: 1, storage: { get: async () => null, set: async k => { if (k === 'sb.log') throw new Error('disk full'); } } }; });
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#p-go'); await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
      await pg.waitForFunction(() => document.getElementById('save-text').textContent === 'Not saved on this device');
      await ctx.close();
    });

    await check('upgrades: data saved by versions 0.1, 0.2 and 0.3 loads and keeps working', async () => {
      const day = 864e5, now = Date.now();
      const formats = {
        '0.1': {
          'sb.log': [{ t: now - 3 * day, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters' }, { t: now - 2 * day, w: 'rhythm', typed: 'rhythm', ok: true, type: '' }, { t: now - day, w: 'separate', typed: 'seperate', ok: false, type: 'Vowel sounds' }],
          'sb.lookups': [{ t: now - day, w: 'conscientious', ok: true }],
          'sb.pending': [{ tab: 'Practice', row: ['2026-12-20 10:00:00', 'separate', 'seperate', 'Wrong', 'Vowel sounds', 'practice'], t: now - day }],
          'sb.opts': { voice: 'device', rate: 1.15 },
          'sb.sheet': 'OLD_SHEET_ID'
        },
        '0.2': {
          'sb.log': [{ t: now - 3 * day, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters', hints: 0 }, { t: now - day, w: 'receive', typed: 'receive', ok: true, type: '', hints: 2 }],
          'sb.lookups': [{ t: now - day, w: 'rhythm', ok: false, mode: 'quick' }],
          'sb.opts': { voice: 'device', rate: 1, font: 'atkinson', ls: 0.12, scale: 1.15, sounds: true, lookMode: 'quick', intro: 1 },
          'sb.lastSave': now - 3600e3
        },
        '0.3': {
          'sb.log': [{ t: now - day, w: 'separate', typed: 'seperate', ok: false, type: 'Vowel sounds', hints: 1 }],
          'sb.lookups': [], 'sb.opts': { intro: 1, lookMode: 'learn', font: 'lexend' }
        }
      };
      for (const [ver, data] of Object.entries(formats)) {
        const ctx = await browser.newContext({ serviceWorkers: 'block' });
        const pg = await ctx.newPage();
        pg.on('pageerror', e => errors.push(`${ver}: ${e.message}`));
        await pg.addInitScript(d => {
          for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v));
        }, data);
        await pg.goto(url);
        await pg.waitForFunction(() => !document.querySelector('main').inert);
        assert.equal(await pg.$eval('#intro', d => d.open), false, `${ver}: existing users skip the introduction`);
        await pg.click('#tab-wordbook');
        const words = await pg.$$eval('#wordbook [data-word]', b => b.map(x => x.dataset.word));
        assert.ok(words.length >= 1, `${ver}: history shows (${words})`);
        await pg.click('#tab-progress');
        assert.match(await text(pg, '#g-nums'), new RegExp(`^${data['sb.log'].length}answers`), `${ver}: answers counted`);
        if (ver === '0.1') {
          await pg.click('#gear');
          assert.equal(await pg.inputValue('#o-rate'), '1.15', '0.1: speed kept');
          await pg.click('#o-done');
          assert.deepEqual(await pg.evaluate(() => [localStorage.getItem('sb.sheet'), localStorage.getItem('sb.pending')]), [null, null], '0.1: the old Sheet keys are cleared');
        }
        if (ver === '0.2') {
          await pg.click('#gear');
          assert.equal(await pg.inputValue('#o-font'), 'atkinson');
          assert.equal(await pg.isChecked('#o-sounds'), true);
          await pg.click('#o-done'); await pg.click('#tab-lookup');
          assert.equal(await pg.isChecked('#l-quick'), true, '0.2: look-up mode kept');
        }
        await pg.click('#tab-practice'); await pg.click('#p-go');
        await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
        assert.ok(await pg.evaluate(n => JSON.parse(localStorage.getItem('sb.log')).length === n + 1, data['sb.log'].length), `${ver}: new answers added to old history`);
        await ctx.close();
      }
    });

    // 1.3: answers carry round fields (r, rn, d, sl, sc, from) that must survive every way history travels.
    const freshPage = async (store = {}) => {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`fields: ${e.message}`));
      await pg.addInitScript(([d, rows]) => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v));
        window.__spoken = [];
        if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text);
      }, [store]);
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      return { ctx, pg };
    };

    await check('history fields: a round writes r on every answer and rn on its first', async () => {
      const { ctx, pg } = await freshPage();
      const saved = () => pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log') || '[]'));
      const heard = () => pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
      await pg.evaluate(() => startRound()); // built by buildRound: has rn
      await pg.fill('#p-in', await heard());
      await pg.click('#p-check');
      await pg.waitForFunction(() => /^2 of/.test(document.getElementById('p-count').textContent));
      await pg.fill('#p-in', 'zzz');
      await pg.click('#p-check');
      const built = (await saved()).slice(-2);
      await pg.evaluate(() => startRound(['necessary'])); // a given list: r, but no rn
      await pg.fill('#p-in', 'necessary');
      await pg.click('#p-check');
      const rows = { built, list: (await saved()).at(-1), size: await pg.evaluate(() => roundSize()) };
      const [a, b] = rows.built;
      assert.ok(Number.isFinite(a.r) && a.r === b.r, 'same r on every answer in a round');
      assert.equal(a.rn, rows.size, 'rn on the first answer');
      assert.equal(b.rn, undefined, 'rn only once');
      assert.ok(Number.isFinite(rows.list.r) && rows.list.r !== a.r && rows.list.rn === undefined, 'a list round has its own r and no rn');
      await ctx.close();
    });

    await check('history fields: backups and merges keep valid fields and drop bad ones', async () => {
      const { ctx, pg } = await freshPage();
      const t = Date.now() - 5000;
      const out = await pg.evaluate(t => {
        const good = { t, w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0, from: 'daily', r: t - 10, rn: 5, d: 12 };
        const sprint = { t: t + 1, w: 'receive', typed: 'receive', ok: true, type: '', hints: 0, from: 'sprint', r: t - 5, sl: 120, sc: 4300 };
        const bad = { t: t + 2, w: 'separate', typed: 'seperate', ok: false, type: 'x', hints: 0, from: 'evil', r: 'soon', rn: 2.5, d: -1, sl: 30, sc: Infinity };
        mergeBackup({ app: 'letterwise', version: 1, log: [good, sprint, bad], lookups: [] });
        const mine = JSON.parse(localStorage.getItem('sb.log'));
        const again = mergeBackup({ app: 'letterwise', version: 1, log: mine, lookups: [] }); // this device's own history adds nothing new
        return { log: mine, again: again.addP.length, stored: mine.length };
      }, t);
      const [g, sp, b] = out.log;
      assert.deepEqual([g.from, g.r, g.rn, g.d], ['daily', t - 10, 5, 12], 'daily fields kept');
      assert.deepEqual([sp.from, sp.sl, sp.sc], ['sprint', 120, 4300], 'sprint fields kept');
      for (const k of ['from', 'r', 'rn', 'd', 'sl', 'sc']) assert.equal(b[k], undefined, `bad ${k} dropped`);
      assert.equal(out.again, 0, 'backup round trip adds nothing');
      assert.equal(out.stored, 3);
      await ctx.close();
    });

    const oldBoxes = rows => { // 0.11.11's stats(), to prove old history replays to the same boxes
      const s = {};
      for (const r of [...rows].sort((x, y) => x.t - y.t)) {
        const o = s[r.w] || (s[r.w] = { box: 0, miss: 0, lastMiss: -Infinity });
        if (r.ok) { if (r.t - o.lastMiss > 36e5 && !((r.hints || 0) >= 2) && r.from !== 'reminder') o.box = Math.min(5, o.box + 1); }
        else { o.box = 0; o.miss++; o.lastMiss = r.t; }
      }
      return Object.fromEntries(Object.entries(s).map(([w, o]) => [w, [o.box, o.miss]]));
    };
    const backup = rows => ({ app: 'letterwise', version: 1, log: rows, lookups: [] });

    await check('levels: history without round fields gives exactly the boxes 0.11.11 gave', async () => {
      const { ctx, pg } = await freshPage();
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const words = ['necessary', 'rhythm', 'separate', 'receive', 'definitely', 'occurrence', 'embarrass', 'library'];
      const rows = []; let t = Date.now() - 400 * 864e5;
      for (let i = 0; i < 3000; i++) {
        t += rnd() < 0.3 ? 864e5 * rnd() * 3 : 36e5 * rnd() * 2;
        const ok = rnd() < 0.7;
        rows.push({ t: Math.round(t), w: words[Math.floor(rnd() * words.length)], typed: ok ? 'x' : 'y' + i, ok, type: ok ? '' : 'x', hints: rnd() < 0.15 ? Math.floor(rnd() * 4) : 0, ...(rnd() < 0.1 ? { from: 'reminder' } : {}) });
      }
      const got = await pg.evaluate(b => { mergeBackup(b); return Object.fromEntries(Object.entries(stats()).map(([w, o]) => [w, [o.box, o.miss]])); }, backup(rows));
      assert.deepEqual(got, oldBoxes(rows));
      await ctx.close();
    });

    await check('levels: one ring per occasion, 20 hours apart, for answers from 1.3 on', async () => {
      const { ctx, pg } = await freshPage();
      const h = 36e5, t0 = Date.now() - 100 * h;
      const row = (dt, ok, extra = {}) => ({ t: t0 + dt * h, w: 'rhythm', typed: ok ? 'rhythm' : 'rythm', ok, type: ok ? '' : 'x', hints: 0, r: t0 + dt * h, ...extra });
      const boxes = await pg.evaluate(([a, b, c, d, e, f]) => {
        const out = [];
        for (const r of [a, b, c, d, e, f]) { mergeBackup({ app: 'letterwise', version: 1, log: [r], lookups: [] }); out.push(stats().rhythm.box); }
        return out;
      }, [row(0, true), row(2, true), row(21, true), row(22, false), row(23.5, true), row(30, true)]);
      // new word: 1; 2 h later: still 1; 21 h after the first ring: 2; a miss: 0; 1.5 h after the miss: 1 (first move
      // after a miss only waits an hour); 6.5 h later: still 1
      assert.deepEqual(boxes, [1, 1, 2, 0, 1, 1]);
      // An older ring (no r) still counts as the last ring for a 1.3 answer.
      const mixed = await pg.evaluate(t0 => {
        const h = 36e5, row = (dt, r) => ({ t: t0 + dt * h, w: 'receive', typed: 'receive', ok: true, type: '', hints: 0, ...(r ? { r: t0 + dt * h } : {}) });
        const out = [];
        for (const r of [row(0, false), row(5, true), row(21, true)]) { mergeBackup({ app: 'letterwise', version: 1, log: [r], lookups: [] }); out.push(stats().receive.box); }
        return out;
      }, t0);
      assert.deepEqual(mixed, [1, 1, 2]);
      await ctx.close();
    });

    await check('levels: when a word comes back, including across a daylight-saving change', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'America/Los_Angeles' });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url);
      const said = await pg.evaluate(() => {
        const now = new Date(2027, 2, 14, 9, 0).getTime(); // the morning clocks go forward
        const o = (box, miss, last = now) => ({ box, miss, last, peak: box });
        return [comesBack(o(1, 1), now), comesBack(o(2, 1), now), comesBack(o(3, 1), now), comesBack(o(0, 1), now), comesBack(o(3, 0), now), comesBack(o(5, 2), now), comesBack(o(1, 0), now)];
      });
      assert.deepEqual(said, ['Comes back tomorrow.', 'Comes back Wednesday.', 'Comes back on Mar 21.', 'Ready for review.', 'Mastered: no review needed.', 'Mastered: no review needed.', 'Comes back tomorrow.']);
      await ctx.close();
    });

    await check('levels: known words come back, at most 2 a round, and reach mastered', async () => {
      const { ctx, pg } = await freshPage();
      const day = 864e5, base = Date.now() - 2 * day;
      const out = await pg.evaluate(([base, day]) => {
        // 300 words (so new words last the whole week and no round is filled with seen ones) each right the first time, two days ago (1 ring, never missed)
        const first = pool().slice(0, 300).map((w, i) => ({ t: base + i, w, typed: w, ok: true, type: '', hints: 0 }));
        mergeBackup({ app: 'letterwise', version: 1, log: first, lookups: [] });
        const perRound = [], start = base + 2 * day;
        let masteredBy = -1;
        for (let d = 0; d < 7; d++) {
          const now = start + d * day, st = stats();
          const rd = buildRound(20, now);
          perRound.push(rd.words.filter(w => st[w] && st[w].miss === 0 && st[w].box >= 1 && st[w].box < 3).length);
          mergeBackup({ app: 'letterwise', version: 1, log: rd.words.map((w, i) => ({ t: now - (rd.words.length - i) * 1000, w, typed: w, ok: true, type: '', hints: 0, r: now - 30000 })), lookups: [] }); // answered just before now
          if (masteredBy < 0 && Object.values(stats()).some(o => o.box >= 3)) masteredBy = d;
        }
        return { perRound, masteredBy, highs: replay().highs.length, mastered: Object.values(stats()).filter(o => o.box >= 3).length };
      }, [base, day]);
      assert.ok(out.perRound.every(k => k <= 2), `at most 2 known reviews a round: ${out.perRound}`);
      assert.ok(out.perRound.some(k => k === 2), 'known words do come back');
      assert.equal(out.masteredBy, 3, 'right on day 0 (2 rings), due 3 days later, then mastered');
      assert.equal(out.highs, out.mastered, 'the replay records each new high in mastered words');
      await ctx.close();
    });

    await check('levels: the plan line, the welcome-back warm-up, and the word history text', async () => {
      const { ctx, pg } = await freshPage();
      const out = await pg.evaluate(() => ({
        all: planLine({ missed: 4, right: 2, looked: 1, fresh: 13 }),
        fresh: planLine({ missed: 0, right: 0, looked: 0, fresh: 20 }),
        one: planLine({ missed: 1, right: 0, looked: 0, fresh: 9 })
      }));
      assert.equal(out.all, 'This round: 4 words you missed before, 2 you got right before, 1 you looked up, and 13 new.');
      assert.equal(out.fresh, 'This round: 20 new words.');
      assert.equal(out.one, 'This round: 1 word you missed before and 9 new.');
      const same = await pg.evaluate(() => { const a = plannedRound(10), b = plannedRound(10); startRound(); return { reused: a === b, first: a.words[0], heard: window.__spoken.at(-1).split('.')[0], fresh: plannedRound(20) !== a }; });
      assert.deepEqual(same, { reused: true, first: same.heard, heard: same.heard, fresh: true }, 'Start gives the planned round, once');
      await pg.evaluate(() => { document.getElementById('p-end').click(); });
      // Six days away with mastered words: the round opens with a warm-up, within the round size.
      const day = 864e5, t = Date.now() - 30 * day;
      const rows = [];
      ['necessary', 'rhythm', 'separate', 'receive'].forEach((w, k) => { for (let i = 0; i < 3; i++) rows.push({ t: t + (i * 2 + k * 0.01) * day, w, typed: w, ok: true, type: '', hints: 0 }); });
      rows.push({ t: Date.now() - 6 * day, w: 'library', typed: 'libary', ok: false, type: 'x', hints: 0 });
      const warm = await pg.evaluate(b => {
        mergeBackup(b);
        const st = stats(), a = buildRound(5), c = buildRound(20);
        const at = rd => rd.words.map((w, i) => (st[w]?.box ?? 0) >= 3 ? i : -1).filter(i => i >= 0).join(',');
        return { five: a.words.length, fiveWarm: a.warm, fiveAt: at(a), twenty: c.words.length, twentyWarm: c.warm, twentyAt: at(c) };
      }, backup(rows));
      assert.deepEqual(warm, { five: 5, fiveWarm: 1, fiveAt: '0', twenty: 20, twentyWarm: 3, twentyAt: '0,1,2' }, 'mastered words only as the warm-up, at the front');
      await pg.evaluate(() => openWord('library'));
      assert.match(await text(pg, '#wd-sum'), /^Practiced 1 time, missed 1\. 0 of 5 rings, learning\. Ready for review\./);
      await pg.evaluate(() => { document.getElementById('wordDlg').close(); openWord('necessary'); });
      assert.match(await text(pg, '#wd-sum'), /^Practiced 3 times\. 3 of 5 rings, mastered\. Mastered: no review needed\./);
      await ctx.close();
    });

    await check('levels: the replay of a 3-year history stays fast', async () => {
      const { ctx, pg } = await freshPage();
      const ms = await pg.evaluate(() => {
        const rows = [], t0 = Date.now() - 3 * 365 * 864e5, P = pool();
        for (let i = 0; i < 33000; i++) rows.push({ t: t0 + i * 2860e3, w: P[i % 500], typed: 'x', ok: i % 3 > 0, type: '', hints: 0, r: t0 + Math.floor(i / 20) * 57200e3 });
        mergeBackup({ app: 'letterwise', version: 1, log: rows, lookups: [] });
        const a = performance.now(); replayNow(); renderAll(); return performance.now() - a; // the replay, then every screen from a fresh cache
      });
      assert.ok(ms < 400, `replay took ${ms.toFixed(0)} ms`);
      await ctx.close();
    });

    await check('tabs: Practice, Look up, Wordbook, Progress, and an old saved Anki tab opens Practice', async () => {
      const { ctx, pg } = await freshPage();
      assert.deepEqual(await pg.$$eval('#tabs button', bs => bs.map(b => [b.id, b.textContent.trim()])), [['tab-practice', 'Practice'], ['tab-lookup', 'Look up'], ['tab-wordbook', 'Wordbook'], ['tab-progress', 'Progress']]);
      assert.equal(await pg.$('#anki'), null, 'no Anki tab');
      assert.match(await text(pg, '#intro'), /Wordbook and Progress: the words you know, and how you're doing\. Anki export is in the Wordbook\./);
      await ctx.close();
      // A snapshot from 0.11 saved with the Anki tab open, and a round in progress: the round still comes back.
      const old = await browser.newPage();
      old.on('pageerror', e => errors.push(`old anki tab: ${e.message}`));
      await old.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        window.claude = { use: async () => null, hot: { snapshot(f) { window.__snap = f; }, ready(cb) { setTimeout(() => cb({ tab: 'anki', session: { words: ['rhythm', 'liaison'], i: 0, res: [], first: {}, helped: {}, answered: {}, hints: 0, score: 0, requeued: {}, phase: 'ask', fb: '' } }), 0); } } };
      });
      await old.goto(url);
      await old.waitForSelector('#p-run:not([hidden])');
      assert.equal(await old.$eval('#tab-practice', b => b.getAttribute('aria-selected')), 'true');
      assert.equal(await old.$eval('#ankiDlg', d => d.open), false, 'the dialog is not reopened');
      assert.equal(await text(old, '#p-count'), '1 of 2');
      assert.equal(await old.evaluate(() => window.__snap().session.kind), 'round', 'a round saved without a kind is a round');
      assert.equal(await old.isVisible('#p-home'), false, 'hidden while the restored round runs');
      await old.close();
    });

    await check('Anki dialog: opens from the summary and from Settings with the right words, and gives focus back', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('#p-go');
      await pg.fill('#p-in', 'qq'); await pg.press('#p-in', 'Enter');
      await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      await pg.$eval('#a-which', e => { e.value = 'all'; }); // a choice left from before is not kept
      await pg.focus('#p-again'); await pg.$eval('#p-toanki', b => b.click()); // a tap that doesn't move focus, as in WebKit
      assert.equal(await pg.$eval('#ankiDlg', d => d.open), true);
      assert.equal(await pg.inputValue('#a-which'), 'missed', 'the summary opens it with Words I\'ve missed');
      assert.match(await text(pg, '#a-count'), /^2 cards from 1 word\.$/);
      await pg.keyboard.press('Escape');
      await pg.waitForFunction(() => document.activeElement.id === 'p-toanki');
      await pg.click('#gear');
      await pg.click('#o-anki');
      assert.equal(await pg.inputValue('#a-which'), 'both', 'Settings opens it with missed and looked up');
      assert.deepEqual(await pg.evaluate(() => [...document.querySelectorAll('dialog[open]')].map(d => d.id).sort()), ['ankiDlg', 'settings'], 'over Settings, which stays open');
      await pg.click('#a-close');
      await pg.waitForFunction(() => document.activeElement.id === 'o-anki'); // focus goes back inside Settings
      assert.equal(await pg.$eval('#settings', d => d.open), true);
      await pg.click('#o-done');
      await ctx.close();
    });

    await check('Anki dialog: the export file is byte for byte the one 0.11.11 made', async () => {
      const gold = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'anki-0.11.11.json'), 'utf8'));
      const { ctx, pg } = await freshPage({ 'sb.log': gold.log, 'sb.lookups': gold.lookups });
      await pg.addInitScript(() => { window.claude = { use: async n => n === 'downloads' ? { save: async r => { window.__saved = r; return { status: 'saved' }; } } : null }; });
      await pg.reload(); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#tab-wordbook'); await pg.click('#wb-anki');
      for (const [key, want] of Object.entries(gold.files)) {
        const [which, nofix] = key.split('-');
        await pg.selectOption('#a-which', which); await pg.setChecked('#a-fix', !nofix);
        await pg.click('#a-dl');
        const got = await pg.evaluate(() => window.__saved);
        assert.equal(got.filename, want.filename, `${key}: file name`);
        assert.ok(got.data === want.data, `${key}: file differs from 0.11.11`);
      }
      await ctx.close();
    });

    // A sample history: P mastered words, of which the first T were missed first (turned around), G getting there,
    // L learning (missed), R that had 3 rings and dropped, all as 0.11 rows (no round fields).
    const sampleLog = ({ P = 0, T = 0, G = 0, L = 0, R = 0 }) => {
      const rows = [], t0 = Date.now() - 60 * 864e5, W = ['necessary', 'rhythm', 'separate', 'accommodate', 'definitely', 'occurrence', 'liaison', 'millennium', 'conscientious', 'embarrass', 'receive', 'believe', 'calendar', 'cemetery', 'committee', 'conscious', 'discipline', 'existence', 'foreign', 'government', 'harass', 'independent', 'judgment', 'knowledge', 'leisure', 'library', 'maintenance', 'mischievous', 'noticeable', 'occasion', 'parallel', 'privilege', 'pronunciation', 'questionnaire', 'recommend', 'restaurant', 'schedule', 'sincerely', 'successful', 'tomorrow'];
      let i = 0; const next = () => W[i++];
      const row = (w, d, ok) => rows.push({ t: t0 + d * 864e5 + i * 1000, w, typed: ok ? w : w.slice(1), ok, type: ok ? '' : 'Silent / missing letter', hints: 0 });
      const groups = { P: [], G: [], L: [], R: [] };
      for (let k = 0; k < P; k++) { const w = next(); groups.P.push(w); if (k < T) row(w, 0, false); row(w, 1, true); row(w, 3, true); row(w, 7, true); }
      for (let k = 0; k < G; k++) { const w = next(); groups.G.push(w); row(w, 50, true); }
      for (let k = 0; k < L; k++) { const w = next(); groups.L.push(w); row(w, 58, false); }
      for (let k = 0; k < R; k++) { const w = next(); groups.R.push(w); row(w, 1, true); row(w, 3, true); row(w, 7, true); row(w, 40, false); }
      return { rows: rows.sort((a, b) => a.t - b.t), groups };
    };

    await check('Wordbook: empty for a new learner, with Start practice that only switches tabs', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('#tab-wordbook');
      assert.equal(await text(pg, '#wb-body'), 'Your Wordbook fills up as you practice. 500 words to discover.Start practice');
      assert.equal(await pg.isVisible('#wb-anki'), false);
      await pg.click('#wb-start');
      assert.equal(await pg.isVisible('#practice'), true);
      assert.equal(await pg.isVisible('#p-run'), false, 'no round started');
      await ctx.close();
    });

    await check('Wordbook: summary, Words to work on, Needs a refresh, one open group, turned around', async () => {
      const { rows, groups } = sampleLog({ P: 12, T: 10, G: 2, L: 3, R: 1 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      await pg.click('#tab-wordbook');
      assert.equal(await text(pg, '.wb-sum'), '12 mastered · 2 getting there · 4 learning');
      assert.equal(await pg.$eval('.wb-bar', e => e.getAttribute('aria-hidden')), 'true', 'the line below says it');
      assert.equal(await text(pg, '.wb-more'), '482 more to discover');
      // Words to work on: the 4 missed words not yet mastered (learning, then the dropped one), each with when it comes back.
      const work = await pg.$$eval('#wb-work .wb-row', bs => bs.map(b => [b.dataset.word, b.querySelector('small').textContent]));
      assert.deepEqual(work.map(w => w[0]).sort(), [...groups.L, ...groups.R].sort());
      assert.equal(work.length, await pg.evaluate(() => toReview().length), 'the list is toReview');
      assert.ok(work.every(([, n]) => /^(Comes back|Ready for review)/.test(n)), JSON.stringify(work));
      assert.equal(await text(pg, '#wb-practice'), 'Practice these 4');
      // Needs a refresh: the earned rings show as outlines.
      const refresh = await pg.$$eval('.wb-card', cs => cs.filter(c => c.querySelector('h3')?.textContent === 'Needs a refresh').map(c => [...c.querySelectorAll('.wb-row')].map(r => [r.dataset.word, r.querySelectorAll('.rings i.was').length, r.querySelector('.rings').getAttribute('aria-label')])));
      assert.deepEqual(refresh, [[[groups.R[0], 3, '0 of 5 rings, needs a refresh, it had 3']]]);
      // Mastered is open, with 6 rows and Show all; the others are closed.
      assert.deepEqual(await pg.$$eval('[data-group]', bs => bs.map(b => [b.dataset.group, b.getAttribute('aria-expanded')])), [['mastered', 'true'], ['getting', 'false'], ['learning', 'false']]);
      assert.equal(await pg.$$eval('#wb-group [data-word]', r => r.length), 6);
      await pg.click('[data-all="mastered"]');
      assert.equal(await pg.$$eval('#wb-group [data-word]', r => r.length), 12);
      await pg.click('[data-group="getting"]');
      assert.deepEqual(await pg.$$eval('[data-group]', bs => bs.map(b => [b.dataset.group, b.getAttribute('aria-expanded')])), [['getting', 'true'], ['mastered', 'false'], ['learning', 'false']], 'one group open at a time');
      assert.equal(await pg.evaluate(() => document.activeElement.dataset.group), 'getting', 'focus stays on the toggle');
      // Turned around: the 8 most recently mastered, then the rest counted.
      assert.equal(await pg.$$eval('.turned button', b => b.length), 8);
      assert.equal(await text(pg, '.turned .msg'), 'and 2 more');
      // Every row opens the word's history.
      await pg.click('.turned button');
      assert.equal(await pg.$eval('#wordDlg', d => d.open), true);
      assert.match(await text(pg, '#wd-sum'), /^Practiced 4 times, missed 1\. 3 of 5 rings, mastered\./);
      await pg.click('#wd-close');
      // An open Wordbook redraws after an answer: a reminder answer that misses a mastered word adds it.
      await pg.evaluate(w => { record(w, 'x', false, 'Other', 0, Date.now(), 'reminder'); renderAll(); }, groups.P[11]);
      assert.equal(await text(pg, '#wb-practice'), 'Practice these 5');
      await ctx.close();
    });

    await check('Wordbook: Practice these N caps at 20 and starts a round of those words', async () => {
      const { rows, groups } = sampleLog({ L: 25 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      await pg.click('#tab-wordbook');
      assert.equal(await pg.$$eval('#wb-work .wb-row', r => r.length), 25, 'the whole list shows');
      assert.equal(await text(pg, '#wb-practice'), 'Practice the first 20');
      await pg.click('#wb-practice');
      assert.equal(await pg.isVisible('#practice'), true);
      assert.equal(await text(pg, '#p-count'), '1 of 20');
      await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
      const last = (await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).at(-1);
      assert.ok(groups.L.includes(last.w), 'a word from the list');
      assert.equal(last.rn, undefined, 'a list round has no round size');
      await ctx.close();
    });

    await check('Practice tab: round sizes, the plan line, and the two numbers, hidden only during a round', async () => {
      const { rows } = sampleLog({ G: 2, L: 3 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      assert.equal(await pg.$('#p-side'), null, 'no sidebar');
      assert.equal(await text(pg, '#p-go'), 'Start 10 words');
      assert.deepEqual(await pg.$$eval('[name=psize]', rs => rs.map(r => [r.value, r.checked])), [['5', false], ['10', true], ['20', false], ['30', false]]);
      for (const n of [5, 10, 30, 20]) {
        await pg.click(`label:has([name=psize][value="${n}"])`);
        assert.equal(await text(pg, '#p-go'), `Start ${n} words`);
        const plan = await text(pg, '#p-plan');
        assert.equal(plan.match(/\d+/g).reduce((a, b) => a + +b, 0), n, `plan line adds up to ${n}: ${plan}`);
      }
      assert.match(await text(pg, '#p-plan'), /^This round: 3 words you missed before, 2 you got right before, and 15 new\.$/);
      await pg.focus('[name=psize][value="20"]'); await pg.keyboard.press('ArrowRight');
      assert.equal(await text(pg, '#p-go'), 'Start 30 words', 'sizes work from the keyboard');
      assert.equal(await pg.$eval('[name=psize][value="30"]', r => r.labels[0].textContent), '30 words');
      await pg.keyboard.press('ArrowLeft');
      assert.equal(await text(pg, '#s-todaybox'), '–Not practiced yet today');
      assert.equal(await text(pg, '#s-reviewbtn'), '3words to review ›');
      await pg.click('#s-reviewbtn');
      assert.equal(await pg.isVisible('#wordbook'), true);
      assert.equal(await pg.evaluate(() => document.activeElement.textContent), 'Words to work on', 'opens at Words to work on');
      assert.equal(await pg.$$eval('#wb-work .wb-row', r => r.length), 3, 'the number is the list');
      await pg.click('#tab-practice');
      await pg.click('label:has([name=psize][value="5"])');
      await pg.click('#p-go');
      assert.equal(await text(pg, '#p-count'), '1 of 5');
      assert.equal(await pg.isVisible('#p-home'), false, 'hidden during a round');
      await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
      assert.equal((await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).at(-1).rn, 5, 'rn is the size chosen');
      await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await pg.isVisible('#p-home'), true, 'shown on the summary');
      assert.equal(await text(pg, '#s-todaybox'), '1practiced today');
      await ctx.close();
    });

    await check('Practice tab: an added word is logged as added; the moved-up and retry lines', async () => {
      const t0 = Date.now() - 10 * 864e5;
      const rows = [0, 2].map(d => ({ t: t0 + d * 864e5, w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 })); // 2 rings
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      const log = () => pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')));
      await pg.evaluate(() => openWord('rhythm')); await pg.click('#wd-practice');
      assert.equal(await text(pg, '#p-count'), '1 of 1');
      await pg.evaluate(() => openWord('liaison'));
      assert.equal(await text(pg, '#wd-practice'), 'Add to this round');
      await pg.click('#wd-practice');
      assert.equal(await text(pg, '#p-count'), '1 of 2');
      await pg.evaluate(() => openWord('rhythm')); await pg.click('#wd-practice'); // the word being asked
      assert.equal(await text(pg, '#p-ctx'), 'rhythm is already in this round.');
      assert.equal(await text(pg, '#p-count'), '1 of 2', 'nothing added');
      await pg.fill('#p-in', 'rhythm'); await pg.press('#p-in', 'Enter');
      await pg.waitForFunction(() => document.getElementById('p-count').textContent === '2 of 2');
      await pg.fill('#p-in', 'liaison'); await pg.press('#p-in', 'Enter');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.deepEqual((await log()).slice(-2).map(r => [r.w, r.from]), [['rhythm', undefined], ['liaison', 'added']]);
      assert.equal(await text(pg, '#p-up'), '2 words moved up · rhythm is now mastered');
      assert.equal(await text(pg, '#p-dsub'), 'Nice work. New words next round.');
      // A retry round that goes right says so.
      await pg.evaluate(() => openWord('separate')); await pg.click('#wd-practice');
      await pg.fill('#p-in', 'seperate'); await pg.press('#p-in', 'Enter');
      await pg.click('#p-hide');
      await pg.fill('#p-in', 'separate'); await pg.press('#p-in', 'Enter');
      await pg.waitForFunction(() => document.getElementById('p-count').textContent === '2 of 2');
      await pg.fill('#p-in', 'separate'); await pg.press('#p-in', 'Enter');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await pg.isVisible('#p-up'), false, 'nothing moved up: no line');
      assert.equal(await text(pg, '#p-retry'), 'Practice this word again now');
      await pg.click('#p-retry');
      await pg.fill('#p-in', 'separate'); await pg.press('#p-in', 'Enter');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-dsub'), 'Right this time. It comes back on later days to lock in.');
      await ctx.close();
    });

    await check('large text on a 320 px phone: the new tabs wrap instead of scrolling sideways', async () => {
      const { rows } = sampleLog({ P: 12, T: 10, G: 2, L: 3, R: 1 });
      rows.push({ t: Date.now() - 864e5, w: 'conscientiousnessless', typed: 'x', ok: false, type: 'Other', hints: 0 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows, 'sb.opts': { intro: 1, scale: 2.4 } });
      await pg.setViewportSize({ width: 320, height: 700 });
      assert.equal(await pg.evaluate(() => document.documentElement.hasAttribute('data-big')), true);
      for (const tab of ['practice', 'wordbook', 'progress']) {
        await pg.click(`#tab-${tab}`);
        const over = await pg.evaluate(t => [...document.querySelectorAll(`#${t} *`)].filter(e => e.offsetParent && !e.classList.contains('vh') && (e.getBoundingClientRect().right > 321 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'hidden')).map(e => e.tagName + '.' + e.className).slice(0, 5), tab);
        assert.deepEqual(over, [], `${tab}: something runs off the screen or is clipped`);
        assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 320), `${tab} scrolls sideways`);
      }
      await ctx.close();
    });

    await check('a round restored while the Wordbook was open says Back to your round', async () => {
      const pg = await browser.newPage();
      pg.on('pageerror', e => errors.push(`restore wordbook: ${e.message}`));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
        localStorage.setItem('sb.log', JSON.stringify([{ t: Date.now() - 2 * 864e5, w: 'rhythm', typed: 'rythm', ok: false, type: 'Other', hints: 0 }]));
        window.claude = { use: async () => null, hot: { snapshot() {}, ready(cb) { setTimeout(() => cb({ tab: 'wordbook', session: { kind: 'list', words: ['rhythm', 'liaison'], i: 0, res: [], first: {}, helped: {}, answered: {}, hints: 0, score: 0, requeued: {}, phase: 'ask', fb: '' } }), 0); } } };
      });
      await pg.goto(url);
      await pg.waitForFunction(() => document.getElementById('wb-practice')?.textContent === 'Back to your round');
      await pg.close();
    });

    await check('streak: one rest day in any 7, worked out in one pass', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'America/Los_Angeles' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`streak: ${e.message}`));
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      const run = (days, today = 1000) => pg.evaluate(([d, t]) => { const k = streakNow(streaksOf(d), t); return [k.n, k.best, k.rest]; }, [days, today]);
      const span = (a, b, skip = []) => Array.from({ length: b - a + 1 }, (_, i) => a + i).filter(d => !skip.includes(d));
      assert.deepEqual(await run(span(990, 1000, [991])), [10, 10, null], 'a gap near the start is a rest day; older than a week, not named');
      assert.deepEqual(await run(span(990, 1000, [992, 998])), [2, 7, null], 'rest days 6 days apart: the second ends the streak');
      assert.deepEqual(await run(span(990, 1000, [992, 999])), [9, 9, 999], 'rest days 7 days apart: the streak goes on');
      assert.deepEqual(await run(span(990, 1000, [995, 996])), [4, 5, null], 'two missed days in a row end it');
      assert.deepEqual(await run(span(990, 999)), [10, 10, null], 'nothing yet today: today is not missed');
      assert.deepEqual(await run(span(990, 998)), [9, 9, 999], 'missed yesterday, nothing today: yesterday is a rest day');
      assert.deepEqual(await run(span(990, 998, [997])), [0, 8, null], 'missed yesterday with a rest day 3 days ago: no streak now');
      assert.deepEqual(await run(span(990, 997)), [0, 8, null], 'last practice 3 days ago');
      assert.deepEqual(await run([]), [0, 0, null], 'no history');
      // Left open past midnight: the same cached pass, a new today.
      await pg.evaluate(() => mergeBackup({ app: 'letterwise', version: 1, log: [2, 1, 0].map(n => ({ t: Date.now() - n * 864e5, w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 })), lookups: [] }));
      assert.deepEqual(await pg.evaluate(() => [0, 1, 2, 3].map(k => streak(Date.now() + k * 864e5).n)), [3, 3, 3, 0], 'tomorrow keeps it, the day after rests, then it ends');
      // Calendar days through a daylight-saving change (14 Mar 2027 in Los Angeles) are one apart.
      assert.deepEqual(await pg.evaluate(() => [12, 13, 14, 15].map(d => dayNum(new Date(2027, 2, d, 23, 30).getTime())).map((n, i, a) => i ? n - a[i - 1] : 0)), [0, 1, 1, 1]);
      assert.equal(await pg.evaluate(() => numDate(dayNum(new Date(2027, 2, 14, 0, 30).getTime())).getDate()), 14);
      const ms = await pg.evaluate(() => { const d = Array.from({ length: 1095 }, (_, i) => 20000 + i).filter(x => x % 9); const a = performance.now(); for (let i = 0; i < 20; i++) streaksOf(d); return (performance.now() - a) / 20; });
      assert.ok(ms < 5, `3 years of days took ${ms.toFixed(2)} ms`);
      await ctx.close();
    });

    await check('streak: the Progress tile names a recent rest day, outlines it on the calendar, and never says 0', async () => {
      const day = 864e5, noon = new Date(); noon.setHours(12, 0, 0, 0);
      const at = n => noon.getTime() - n * day;
      const row = n => ({ t: at(n), w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 });
      const { ctx, pg } = await freshPage({ 'sb.log': [5, 4, 3, 1, 0].map(row) });
      await pg.click('#tab-progress');
      const wd = new Date(at(2)).toLocaleDateString('en-US', { weekday: 'long' });
      assert.equal(await text(pg, '#g-streak'), `5-day streak · rested ${wd}`);
      assert.equal(await pg.$$eval('#g-cal i.rest', c => c.map(x => x.dataset.tip)).then(t => t.length), 1);
      assert.match(await pg.$eval('#g-cal i.rest', c => c.dataset.tip), /: rest day$/);
      assert.doesNotMatch(await text(pg, '#g-nums'), /streak/, 'the streak is not repeated in the numbers');
      await ctx.close();
      const old = await freshPage({ 'sb.log': [20, 19, 18, 10].map(row) });
      await old.pg.click('#tab-progress');
      assert.equal(await text(old.pg, '#g-streak'), 'Best streak: 3 days');
      await old.ctx.close();
      const none = await freshPage();
      await none.pg.click('#tab-progress');
      assert.equal(await none.pg.isVisible('#g-streak'), false, 'no history: no tile');
      await none.ctx.close();
    });

    await check('tiles: a right answer flips in, typing during the pause carries on, Enter and Next move on', async () => {
      const { ctx, pg } = await freshPage();
      const word = () => pg.evaluate(() => window.__spoken.at(-1));
      await pg.evaluate(() => startRound(['rhythm', 'liaison', 'separate'], 'list'));
      const n0 = (await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log') || '[]'))).length;
      await pg.fill('#p-in', await word()); await pg.press('#p-in', 'Enter');
      // Nothing waits on the animation: the answer is logged and the verdict shown at once.
      assert.equal((await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).length, n0 + 1);
      assert.equal(await text(pg, '#p-fb .verdict'), 'Correct');
      const anim = await pg.$$eval('#p-fb .tile', ts => ts.map(t => [getComputedStyle(t).animationName, parseFloat(getComputedStyle(t).animationDelay) * 1000]));
      assert.ok(anim.every(([a]) => a === 'flip'), JSON.stringify(anim));
      assert.ok(anim.at(-1)[1] + 240 <= 600, `the last tile finishes by 600 ms (${anim.at(-1)[1]} ms delay)`);
      assert.equal(await pg.isVisible('#p-next'), true, 'a Next button');
      assert.equal(await pg.$eval('#p-in', e => e.disabled || e.readOnly), false, 'the box stays editable');
      await pg.keyboard.type('s'); // the first letter of the next word, typed during the pause
      assert.equal(await text(pg, '#p-count'), '2 of 3');
      assert.equal(await pg.inputValue('#p-in'), 's', 'the letter carries on');
      await pg.fill('#p-in', await word()); await pg.press('#p-in', 'Enter');
      await pg.press('#p-in', 'Enter'); // a fresh press, straight away
      assert.equal(await text(pg, '#p-count'), '3 of 3', 'Enter moves on straight away');
      await pg.fill('#p-in', await word()); await pg.press('#p-in', 'Enter');
      await pg.click('#p-next');
      await pg.waitForSelector('#p-done:not([hidden])');
      await ctx.close();
    });

    await check('tiles: Reduce Motion shows them without animation; a miss labels the difference', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`reduce: ${e.message}`));
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.evaluate(() => startRound(['receive', 'receive'], 'list'));
      await pg.fill('#p-in', 'recieve'); await pg.press('#p-in', 'Enter');
      assert.equal(await pg.$eval('#p-fb .tiles', e => e.getAttribute('aria-label')), 'You typed recieve; correct: receive, i and e swapped');
      assert.equal(await pg.evaluate(() => [diffText('neccesary', 'necessary'), diffText('rythm', 'rhythm')].join(' | ')), 'missing s, extra c | missing h');
      assert.equal(await pg.evaluate(() => [whyHard('conceivable'), whyHard('conscious'), whyHard('science')].join(' | ')), 'ei after c, as the rhyme says, though ie looks just as likely. | The sc here sounds like sh. | The c after the s is silent.');
      assert.equal(await pg.evaluate(() => [diffText('rec ieve', 'receive'), diffText('posesion', 'possession')].join(' | ')), 'missing i, extra a space and i | missing 2 s\'s');
      assert.ok(await pg.$$eval('#p-fb .tile', ts => ts.every(t => getComputedStyle(t).animationName === 'none')));
      await pg.click('#p-hide'); await pg.fill('#p-in', 'receive'); await pg.press('#p-in', 'Enter');
      assert.ok(await pg.$$eval('#p-fb .tile', ts => ts.length > 0 && ts.every(t => getComputedStyle(t).animationName === 'none')), 'no flip with Reduce Motion');
      await ctx.close();
    });

    await check('tiles: a long word stays under 600 ms, with at most 12 taps then one right vibration', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`taps: ${e.message}`));
      await pg.addInitScript(() => {
        localStorage.setItem('sb.opts', JSON.stringify({ intro: 1, haptics: true }));
        window.__h = [];
        window.LetterwisePlatform = { api: 1, name: 'test', haptic: k => { window.__h.push(k); } };
      });
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.evaluate(() => startRound(['characteristic'], 'list'));
      await pg.evaluate(() => { window.__h = []; });
      await pg.fill('#p-in', 'characteristic'); await pg.press('#p-in', 'Enter');
      await pg.waitForTimeout(700);
      const taps = await pg.evaluate(() => window.__h);
      const n = taps.filter(k => k === 'tap').length;
      assert.ok(n === 12 && taps.at(-1) === 'right' && taps.filter(k => k === 'right').length === 1, JSON.stringify(taps));
      await ctx.close();
      const slow = await browser.newContext({ serviceWorkers: 'block' });
      const p2 = await slow.newPage();
      await p2.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await p2.goto(url); await p2.waitForFunction(() => !document.querySelector('main').inert);
      await p2.evaluate(() => startRound(['characteristic'], 'list'));
      await p2.fill('#p-in', 'characteristic'); await p2.press('#p-in', 'Enter');
      const last = await p2.evaluate(() => { const t = [...document.querySelectorAll('#p-fb .tile')]; return parseFloat(getComputedStyle(t.at(-1)).animationDelay) * 1000 + parseFloat(getComputedStyle(t.at(-1)).animationDuration) * 1000; });
      assert.ok(last <= 600, `characteristic finishes at ${last} ms`);
      await slow.close();
    });

    // The Daily five, on a fixed date: 12 Jan 2027 is day 12.
    const dailyPage = async (adapter = '', date = new Date(2027, 0, 12, 10)) => {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`daily: ${e.message}`));
      await pg.clock.setFixedTime(date);
      await pg.addInitScript(a => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })); window.__spoken = []; if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text); if (a) eval(a); }, adapter);
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      return { ctx, pg };
    };

    await check('Daily five: a frozen list, the same words for a date, golden days 1-200', async () => {
      const crypto = require('crypto');
      const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'daily-words.json'), 'utf8'));
      const hash = l => crypto.createHash('sha256').update(JSON.stringify(l)).digest('hex');
      const FROZEN = '5c39775988d2436be4749b43ba1f703c9b59898dc47a588e23267aa351f28b98';
      assert.ok(list.length >= 450, `${list.length} words`);
      assert.equal(hash(list), FROZEN, 'data/daily-words.json must never change');
      const built = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/const DAILY = (\[.*?\]);/)[1];
      assert.equal(hash(JSON.parse(built)), FROZEN, 'the built page carries the frozen list');
      const { ctx, pg } = await dailyPage();
      const gold = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'daily-golden.json'), 'utf8')).days;
      const got = await pg.evaluate(() => Array.from({ length: 200 }, (_, i) => { const f = dailyFive(i + 1); return [f.n, f.words.join(' '), f.wotd]; }));
      assert.deepEqual(got, gold, 'days 1-200 are pinned');
      assert.equal(await pg.evaluate(() => dailyNum()), 12);
      assert.equal(await pg.evaluate(() => [dailyNum(new Date(2027, 0, 12, 0, 1).getTime()), dailyNum(new Date(2027, 0, 12, 23, 59).getTime())].join()), '12,12', 'one number all day');
      assert.equal(await pg.evaluate(() => new Set(Array.from({ length: 90 }, (_, i) => dailyFive(i + 1).words).flat()).size), 450, 'no repeats in a 90-day cycle');
      assert.equal(await text(pg, '#p-daily h3'), 'Daily five #12');
      assert.equal(await text(pg, '#p-daily .msg'), `Word of the day: ${gold[11][2].length} letters`);
      await ctx.close();
      const early = await dailyPage('', new Date(2026, 11, 31, 10));
      assert.equal(await early.pg.isVisible('#p-daily'), false, 'no card before day 1');
      await early.ctx.close();
    });

    await check('Daily five: in order, no requeue, resumable, then the done card and the Word of the day', async () => {
      const { ctx, pg } = await dailyPage();
      const five = await pg.evaluate(() => dailyFive(12));
      await pg.click('#d-play');
      assert.equal(await text(pg, '#p-count'), '1 of 5');
      assert.equal(await pg.evaluate(() => window.__spoken.at(-1).split('.')[0]), five.words[0], 'not shuffled');
      await pg.fill('#p-in', 'qqq'); await pg.press('#p-in', 'Enter'); // a miss
      await pg.click('#p-hide'); await pg.fill('#p-in', five.words[0]); await pg.press('#p-in', 'Enter');
      await pg.waitForFunction(() => document.getElementById('p-count').textContent === '2 of 5');
      assert.equal(await pg.$$eval('#p-dots i', d => d.length), 5, 'a miss is not asked again');
      await pg.fill('#p-in', five.words[1]); await pg.press('#p-in', 'Enter');
      await pg.click('#p-next');
      await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await pg.isVisible('#p-wotd'), false, 'the Word of the day is not given away');
      assert.equal(await text(pg, '#p-daily #d-play'), 'Carry on');
      const rows = (await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).map(r => [r.w, r.from, r.d]);
      assert.deepEqual(rows, [[five.words[0], 'daily', 12], [five.words[1], 'daily', 12]]);
      await pg.click('#d-play');
      assert.equal(await text(pg, '#p-count'), '1 of 3', 'carries on with the words not yet answered');
      // Add to this round during a Daily five keeps the word for the next round.
      await pg.evaluate(() => openWord('zeitgeist')); // not a list word, so never in the planned round
      assert.equal(await text(pg, '#wd-practice'), 'Add to your next round');
      await pg.click('#wd-practice');
      assert.equal(await text(pg, '#p-ctx'), 'zeitgeist will be in your next round.');
      for (const w of five.words.slice(2)) { await pg.fill('#p-in', w); await pg.press('#p-in', 'Enter'); await pg.click('#p-next'); }
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-dsub'), 'New five tomorrow.');
      assert.match(await text(pg, '#p-wotd'), new RegExp(`^Word of the day${five.wotd}`));
      assert.equal(await text(pg, '#p-daily p'), 'Daily five #12 done · 4/5');
      await pg.click('#p-again');
      assert.equal(await pg.$$eval('#p-dots i', d => d.length), 11, 'the added word joins the next round');
      await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
      assert.equal((await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).at(-1).rn, 10, 'rn is the size chosen, not counting the added word');
      await ctx.close();
    });

    await check('Daily five: sharing falls back in order, and cancelling does nothing', async () => {
      const play = async pg => {
        const five = await pg.evaluate(() => dailyFive(12));
        await pg.click('#d-play');
        for (const [i, w] of five.words.entries()) {
          if (i === 1) { await pg.click('#p-hintbtn'); }
          await pg.fill('#p-in', i === 4 ? 'qqq' : w); await pg.press('#p-in', 'Enter');
          if (i === 4) break;
          await pg.click('#p-next');
        }
        await pg.click('#p-end');
        await pg.waitForSelector('#p-done:not([hidden])');
      };
      const cancel = await dailyPage("window.__shared = []; window.__copied = []; window.LetterwisePlatform = { api: 1, name: 'test', shareText: async t => { window.__shared.push(t); return false; }, copy: async t => { window.__copied.push(t); return true; } };");
      await play(cancel.pg);
      await cancel.pg.click('#d-share');
      await cancel.pg.waitForFunction(() => window.__shared.length === 1);
      assert.equal(await cancel.pg.evaluate(() => window.__shared[0]), 'Letterwise daily #12\n🟩🟨🟩🟩⬜  4/5 (1 with hints)\nletterwise.rickychang.com');
      assert.equal(await cancel.pg.evaluate(() => window.__copied.length), 0, 'cancelling does not fall through to copying');
      await cancel.ctx.close();
      const fail = await dailyPage("window.__copied = []; window.LetterwisePlatform = { api: 1, name: 'test', shareText: async () => { throw new Error('no share sheet'); }, copy: async t => { window.__copied.push(t); return true; } }; Object.defineProperty(navigator, 'share', { value: undefined });");
      await play(fail.pg);
      await fail.pg.click('#d-share');
      await fail.pg.waitForFunction(() => /Copied/.test(document.getElementById('d-msg').textContent));
      assert.equal(await fail.pg.evaluate(() => window.__copied.length), 1, 'an error falls through to copying');
      await fail.ctx.close();
      for (const [how, want] of [['resolve', ''], ['abort', ''], ['deny', 'Copied']]) {
        const nav = await dailyPage(`window.__copied = []; window.LetterwisePlatform = { api: 1, name: 'test', copy: async t => { window.__copied.push(t); return true; } }; Object.defineProperty(navigator, 'share', { value: async () => { window.__navShared = 1; ${how === 'resolve' ? '' : `throw new DOMException('x', '${how === 'abort' ? 'AbortError' : 'NotAllowedError'}');`} } });`);
        await play(nav.pg);
        await nav.pg.click('#d-share');
        await nav.pg.waitForFunction(() => window.__navShared === 1);
        await nav.pg.waitForTimeout(100);
        assert.match(await text(nav.pg, '#d-msg'), new RegExp(want ? `^${want}` : '^$'), `navigator.share ${how}`);
        assert.equal(await nav.pg.evaluate(() => window.__copied.length), want ? 1 : 0, `navigator.share ${how}: copied?`);
        await nav.ctx.close();
      }
      const shown = await dailyPage("window.LetterwisePlatform = { api: 1, name: 'test', copy: async () => false }; Object.defineProperty(navigator, 'share', { value: undefined });");
      await play(shown.pg);
      await shown.pg.click('#d-share');
      await shown.pg.waitForSelector('#d-msg textarea');
      assert.match(await shown.pg.$eval('#d-msg textarea', t => t.value), /^Letterwise daily #12\n/);
      await shown.ctx.close();
    });

    await check('badges: worked out the same way every time from a sample history, with the intro line once', async () => {
      const { rows } = sampleLog({ P: 12, T: 10, G: 2, L: 3, R: 1 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows, 'sb.opts': { intro: 1 } });
      const got = () => pg.evaluate(() => Object.entries(badges()).map(([k, v]) => [k, v.t]).sort());
      const a = await got();
      assert.deepEqual(a.map(x => x[0]), ['first', 'fixed', 'mastered', 'ten', 'welcome'].sort(), 'Welcome back too: the sample has a 6-week gap');
      await pg.reload(); await pg.waitForFunction(() => !document.querySelector('main').inert);
      assert.deepEqual(await got(), a, 'same badges and dates after a reload');
      await pg.click('#tab-progress');
      assert.equal(await text(pg, '#g-badgeintro'), "You've already earned 5 badges.");
      assert.equal(await pg.$$eval('#g-badges .badge:not(.locked)', b => b.length), 5);
      assert.equal(await pg.$$eval('#g-badges .badge.locked', b => b.length), 3, 'the next 3 to earn');
      assert.match(await pg.$eval('#g-badges .badge.locked', b => b.getAttribute('aria-label')), /, not yet: /);
      assert.equal(await text(pg, '#g-badgemore'), 'More to find as you go.');
      await pg.click('[data-badge="fixed"]');
      assert.match(await text(pg, '#g-badgemsg'), /^Fixed it: You got \w+ right after missing it on an earlier day\. Earned /);
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts')).badgesIntro), 1, 'shown once: the flag is saved');
      await ctx.close();
      const fresh = await freshPage();
      assert.equal(await fresh.pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts')).badgesIntro), 1, 'a new user never sees the line');
      await fresh.ctx.close();
    });

    await check('badges: Perfect round and Stuck with it follow the exact round rules', async () => {
      const t0 = Date.now() - 5 * 864e5, W = ['necessary', 'rhythm', 'separate', 'accommodate', 'definitely', 'occurrence', 'liaison', 'millennium', 'conscientious', 'embarrass', 'receive', 'believe', 'calendar', 'cemetery', 'committee', 'conscious', 'discipline', 'existence', 'foreign', 'government', 'harass'];
      const round = (n, { rn = n, miss = -1, added = -1, words = W } = {}) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * 1000, w: words[i % words.length], typed: i === miss ? 'x' : words[i % words.length], ok: i !== miss, type: i === miss ? 'Other' : '', hints: 0, r: t0, ...(i === 0 ? { rn } : {}), ...(i === added ? { from: 'added' } : {}) }));
      const has = async (rows, id) => { const { ctx, pg } = await freshPage({ 'sb.log': rows }); const r = await pg.evaluate(b => !!badges()[b], id); await ctx.close(); return r; };
      assert.equal(await has(round(10), 'perfect'), true, 'a finished round of 10, all right');
      assert.equal(await has(round(9, { rn: 10 }), 'perfect'), false, 'ended early');
      assert.equal(await has(round(10, { added: 9 }), 'perfect'), false, 'with an added row');
      assert.equal(await has(round(10, { miss: 3 }), 'perfect'), false, 'with a miss');
      assert.equal(await has(round(11, { rn: 10, added: 10, words: W.slice(0, 11) }), 'perfect'), false, 'an added row after the round\'s own words');
      assert.equal(await has(round(21, { rn: 20, added: 20 }), 'stuck'), false, 'Stuck with it: an added row after the 20');
      const t1 = Date.now() - 3 * 864e5, row = (d, ok, h = 0) => ({ t: t1 + d * 864e5 + h * 36e5, w: 'rhythm', typed: ok ? 'rhythm' : 'rythm', ok, type: ok ? '' : 'Other', hints: 0 });
      assert.equal(await has([row(0, false), row(1, false), row(1, true, 2)], 'fixed'), true, 'Fixed it: missed Monday and Tuesday, right later on Tuesday');
      assert.equal(await has(round(20), 'stuck'), true, 'a round of 20 finished');
      assert.equal(await has(round(20, { words: W.slice(0, 15) }), 'stuck'), false, '20 rows from requeued words, ended early');
      assert.equal(await has(round(20, { added: 5 }), 'stuck'), false, 'with an added row');
    });

    await check('badges: the round summary celebrates what this round earned, and a restore celebrates nothing', async () => {
      const { rows } = sampleLog({ P: 12, T: 10 });
      rows.push({ t: Date.now() - 864e5, w: 'calendar', typed: 'calendar', ok: true, type: '', hints: 0 }); // practised yesterday: no Welcome back
      const { ctx, pg } = await freshPage();
      await pg.evaluate(r => mergeBackup({ app: 'letterwise', version: 1, log: r, lookups: [] }), rows); // like a late iCloud merge
      await pg.evaluate(() => startRound(['rhythm'], 'word'));
      await pg.fill('#p-in', 'rhythm'); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-badge'), '', 'nothing earned in this round');
      await ctx.close();
      const p2 = await freshPage();
      await p2.pg.click('label:has([name=psize][value="10"])');
      await p2.pg.click('#p-go');
      for (let i = 0; i < 10; i++) {
        await p2.pg.fill('#p-in', await p2.pg.evaluate(() => window.__spoken.at(-1).split('.')[0])); await p2.pg.press('#p-in', 'Enter');
        await p2.pg.click('#p-next');
      }
      await p2.pg.waitForSelector('#p-done:not([hidden])');
      assert.match(await text(p2.pg, '#p-badge'), /New badge: First steps\..*New badge: Perfect round\. All 10 right first time, with no hints\./);
      await p2.ctx.close();
    });

    await check('streak: a Progress tab left open past midnight redraws', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`midnight: ${e.message}`));
      const D = new Date(2027, 1, 10, 23, 59, 50), noon = n => new Date(2027, 1, 10 - n, 12).getTime();
      await pg.clock.install({ time: D });
      await pg.addInitScript(rows => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })); localStorage.setItem('sb.log', JSON.stringify(rows)); }, [3, 2, 1].map(n => ({ t: noon(n), w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 })));
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#tab-progress');
      assert.equal(await text(pg, '#g-streak'), '3-day streak');
      await pg.clock.runFor(30000);
      assert.equal(await text(pg, '#g-streak'), '3-day streak · rested Wednesday', 'after midnight, yesterday (10 Feb) is a rest day');
      await ctx.close();
    });

    await check('Sprint: unlocks at exactly the 21st mastered word, stays after a miss, and is revealed in a round summary', async () => {
      const unlocked = async (P, extra = []) => { const { rows } = sampleLog({ P }); const { ctx, pg } = await freshPage({ 'sb.log': [...rows, ...extra] }); const r = await pg.evaluate(() => !!sprintUnlocked()); await ctx.close(); return r; };
      assert.equal(await unlocked(20), false, '20 mastered: not yet');
      assert.equal(await unlocked(21), true, '21 mastered');
      assert.equal(await unlocked(21, [{ t: Date.now() - 1000, w: 'necessary', typed: 'x', ok: false, type: 'Other', hints: 0 }]), true, 'a later miss does not lock it again');
      const { rows } = sampleLog({ P: 21 });
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      assert.equal(await pg.isVisible('#p-sprintrow'), false, 'not mentioned before the reveal');
      await pg.click('#tab-progress');
      assert.equal(await pg.isVisible('#g-sprint'), false);
      assert.equal(await pg.$('[data-badge="sprinter"]'), null, 'the secret badge stays hidden');
      await pg.click('#tab-practice');
      await pg.evaluate(() => startRound(['calendar'], 'word'));
      await pg.fill('#p-in', 'calendar'); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.match(await text(pg, '#p-badge'), /You've mastered more than 20 words, so here's something new: Sprint\./);
      assert.equal(await pg.isVisible('#p-sprintrow'), true);
      await pg.click('#tab-progress');
      assert.equal(await pg.isVisible('[data-badge="sprinter"]'), true);
      assert.equal(await text(pg, '#g-sprinttext'), "No sprints yet. It's on the Practice tab whenever you want it.");
      await ctx.close();
    });

    const sprintPage = async (extra = [], clock = false) => {
      const { rows } = sampleLog({ P: 21 });
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`sprint: ${e.message}`));
      if (clock) await pg.clock.install();
      await pg.addInitScript(r => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1, sprintRevealed: 1, badgesIntro: 1 })); localStorage.setItem('sb.log', JSON.stringify(r)); window.__spoken = []; if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text); }, [...rows, ...extra]);
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      return { ctx, pg };
    };
    const startSprintUI = async (pg, sl, clock) => { await pg.click(`[data-sprint="${sl}"]`); if (clock) await pg.clock.runFor(2500); await pg.waitForFunction(() => document.getElementById('sp-count').textContent === '' && window.__spoken?.length); };

    await check('Sprint: its answers change no stat, streak or reminder question, and No timer ends at 20', async () => {
      const { ctx, pg } = await sprintPage();
      const snap = () => pg.evaluate(() => JSON.stringify([stats(), streak(), learningLog().length, reminderQuiz().map(q => q.answer).sort()]));
      const before = await snap();
      await startSprintUI(pg, 0);
      assert.equal(await pg.evaluate(() => roundRunning()), true, 'a sprint is a running round');
      for (let i = 0; i < 20; i++) { await pg.fill('#sp-in', 'zz'); await pg.press('#sp-in', 'Enter'); }
      await pg.waitForSelector('#p-done:not([hidden])');
      const rows = (await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).filter(r => r.from === 'sprint');
      assert.equal(rows.length, 20);
      assert.ok(rows.every(r => r.sl === 0 && Number.isFinite(r.sc) && Number.isFinite(r.r)), JSON.stringify(rows[0]));
      assert.equal(await snap(), before, 'nothing about learning changed');
      assert.equal(await text(pg, '#p-dtitle'), 'Sprint ended', 'nothing right: no 0/20');
      assert.equal(await text(pg, '#p-retry'), 'Practice the 20 you missed'.replace('20', String(new Set(rows.map(r => r.w)).size)));
      await ctx.close();
    });

    await check('Sprint: a removal after a Sprint never brings back the last round\'s review table (review round 1)', async () => {
      const { ctx, pg } = await sprintPage();
      await pg.evaluate(() => startRound(['accommodate'], 'list'));
      await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter'); await pg.click('#p-hide');
      await pg.fill('#p-in', 'accommodate'); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      if (await pg.isVisible('#p-end')) await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await pg.isVisible('#p-review'), true, 'the list round had a review table');
      await pg.click('#tab-practice');
      await startSprintUI(pg, 0);
      for (let i = 0; i < 20; i++) { await pg.fill('#sp-in', 'zz'); await pg.press('#sp-in', 'Enter'); }
      await pg.waitForSelector('#p-done:not([hidden])');
      const missed = await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')).filter(r => r.from === 'sprint')[0].w);
      await pg.evaluate(w => removeHistory({ words: [w], scope: 'all' }), missed);
      assert.equal(await pg.isVisible('#p-review'), false, 'no review table on a Sprint summary');
      assert.equal(await pg.$$eval('#p-rbody tr', r => r.length), 0);
      assert.doesNotMatch(await text(pg, '#p-retry'), new RegExp(missed));
      await ctx.close();
    });

    await check('Sprint: a sprint left early is never a best; No timer ranks right answers before time', async () => {
      const r1 = Date.now() - 5 * 864e5, r2 = r1 + 3600e3, W = ['necessary', 'rhythm', 'separate', 'accommodate', 'definitely'];
      const run = (r, right, time) => Array.from({ length: 20 }, (_, i) => ({ t: r + i * 1000, w: W[i % 5], typed: i < right ? W[i % 5] : 'x', ok: i < right, type: i < right ? '' : 'Other', hints: 0, from: 'sprint', r, sl: 0, sc: Math.round(time * (i + 1) / 20) }));
      const { ctx, pg } = await sprintPage([...run(r1, 19, 100000), ...run(r2, 18, 60000)]);
      assert.deepEqual(await pg.evaluate(() => { const b = sprintBest(0); return [b.right, b.time]; }), [19, 100000], '19 right in 1:40 beats 18 in 1:00');
      await startSprintUI(pg, 60);
      await pg.fill('#sp-in', await pg.evaluate(() => window.__spoken.at(-1))); await pg.press('#sp-in', 'Enter');
      await pg.click('#sp-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-dsub'), "Ended early, so it doesn't count as a best.");
      assert.equal(await pg.evaluate(() => sprintBest(60)), null);
      await pg.click('[data-sprint="60"]');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'sp-in', 'the answer box is focused from the tap, so the phone keyboard comes up');
      assert.equal(await pg.$eval('#sp-in', e => e.readOnly || e.disabled), false, 'editable during the 3-2-1 (a read-only box gets no keyboard on Android)');
      await pg.keyboard.type('xx'); // typed during the count-in: cleared at go, never checked
      await pg.waitForFunction(() => window.__spoken?.length && document.getElementById('sp-count').textContent === '');
      assert.equal(await pg.inputValue('#sp-in'), '');
      await pg.click('#sp-end');
      assert.equal(await text(pg, '#p-dtitle'), 'Sprint ended', 'nothing right: no 0');
      await ctx.close();
    });

    await check('Sprint: switching tabs, Settings and a look-up end it; showTab practice does not; time up logs one closing row', async () => {
      const { ctx, pg } = await sprintPage();
      const running = () => pg.evaluate(() => sprintRunning());
      await startSprintUI(pg, 60);
      await pg.evaluate(() => showTab('practice'));
      assert.equal(await running(), true, 'showTab practice keeps it going');
      await pg.click('#tab-wordbook');
      assert.equal(await running(), false, 'a tab switch ends it');
      await pg.click('#tab-practice'); await startSprintUI(pg, 60);
      await pg.click('#gear');
      assert.equal(await running(), false, 'opening Settings ends it');
      await pg.click('#o-done');
      await startSprintUI(pg, 60);
      await pg.evaluate(() => runAction({ type: 'lookup', word: 'necessary' }));
      assert.equal(await running(), false, 'a look-up from Siri or a share ends it');
      await ctx.close();
      const timed = await sprintPage([], true);
      await startSprintUI(timed.pg, 60, true);
      await timed.pg.fill('#sp-in', await timed.pg.evaluate(() => window.__spoken.at(-1))); await timed.pg.press('#sp-in', 'Enter');
      await timed.pg.clock.runFor(61000);
      await timed.pg.waitForSelector('#p-done:not([hidden])');
      const last = (await timed.pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')))).at(-1);
      assert.deepEqual([last.type, last.from, last.sl, last.sc, last.typed, last.ok], ['Time up', 'sprint', 60, 60000, '', false]);
      assert.equal(await text(timed.pg, '#p-dtitle'), '1 word right');
      assert.equal(await text(timed.pg, '#p-dsub'), 'New best');
      assert.equal(await timed.pg.evaluate(() => learningLog().some(r => r.type === 'Time up' || r.from === 'sprint')), false);
      await timed.ctx.close();
    });

    await check('encouragement: verdicts that feel different, Move on, and a summary that leads with what went right', async () => {
      const d = 864e5, t0 = Date.now() - 10 * d;
      const rows = [
        { t: t0, w: 'rhythm', typed: 'rythm', ok: false, type: 'Silent / missing letter', hints: 0 }, // missed on an earlier day
        ...[0, 2].map(k => ({ t: t0 + (k + 1) * d, w: 'calendar', typed: 'calendar', ok: true, type: '', hints: 0 })), // 2 rings
      ];
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      assert.equal(await pg.evaluate(() => [explain('nife', 'knife', 'Silent / missing letter'), explain('necesary', 'necessary', 'Missing letter'), explain('xqzt', 'rhythm', 'Other')].join(' | ')),
        "knife has a silent k. Silent letters are easy to miss. | necessary needs a second s too. | That's a long way from it. Look at the word, then try again.", 'a far guess is not "tricky spots"');
      assert.equal(await pg.evaluate(() => [explain('knowlege', 'knowledge', 'Missing letter'), explain('wensday', 'Wednesday', 'Missing letter'), explain('accoodate', 'accommodate', 'Missing letter')].join(' | ')), 'knowledge also has "d". | Wednesday also has "d" and "e". | accommodate also has double m.');
      assert.equal(await pg.evaluate(() => ['alloed', 'beginng', 'rythm', 'thum', 'probaly'].map(t => { const w = { alloed: 'allotted', beginng: 'beginning', rythm: 'rhythm', thum: 'thumb', probaly: 'probably' }[t]; return explain(t, w, mistakeType(t, w)); }).join(' | ')),
        'allotted also has double t. | beginning also has "i" and "n". | rhythm has a silent h. Silent letters are easy to miss. | thumb has a silent b. Silent letters are easy to miss. | probably also has "b".');
      assert.equal(await pg.evaluate(() => gapped('ox', '')), 'o_', 'a 2-letter word still gets a gap');
      assert.equal(await pg.evaluate(() => [gapped('calendar', 'calender'), gapped('calendar', '')].join(' ')).then(x => /_/.test(x.split(' ')[0]) && /_/.test(x.split(' ')[1])), true, 'words with no tricky spot still get gaps');
      await pg.evaluate(() => startRound(['rhythm', 'calendar', 'liaison', 'separate'], 'list'));
      const ask = () => pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
      const seen = {};
      for (let i = 0; i < 4; i++) {
        const w = await ask();
        if (w === 'liaison') { await pg.click('#p-hintbtn'); await pg.fill('#p-in', w); await pg.press('#p-in', 'Enter'); seen[w] = await text(pg, '#p-fb .verdict'); }
        else if (w === 'separate') {
          await pg.fill('#p-in', 'seperate'); await pg.press('#p-in', 'Enter');
          for (let k = 0; k < 2; k++) { await pg.click('#p-hide'); await pg.fill('#p-in', 'seperat'); await pg.press('#p-in', 'Enter'); }
          if (i < 3) { // another word is still ahead to move on to
            assert.equal(await text(pg, '#p-fb .verdict'), 'Close. Look once more, or move on and it comes back later.');
            assert.equal(await pg.isVisible('#p-moveon'), true, 'Move on after the second wrong retype');
            await pg.click('#p-moveon');
          } else { // the last word: a way on all the same, which finishes the round
            assert.equal(await text(pg, '#p-fb .verdict'), 'Close. Look once more, or finish the round. It comes back in your next rounds.');
            assert.equal(await pg.isVisible('#p-moveon'), true, 'a way on from the last word too');
            assert.equal(await text(pg, '#p-moveon'), 'Finish round');
            await pg.click('#p-hide'); await pg.fill('#p-in', 'separate'); await pg.press('#p-in', 'Enter');
          }
          continue;
        } else { await pg.fill('#p-in', w); await pg.press('#p-in', 'Enter'); seen[w] = await text(pg, '#p-fb .verdict'); }
        await pg.click('#p-next');
      }
      assert.deepEqual(seen, { rhythm: 'Fixed it', calendar: 'Correct · now mastered', liaison: 'Got it, with a hint' });
      if (await pg.isVisible('#p-end')) await pg.click('#p-end'); // separate comes back later in the round; end here
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-dtitle'), '3 of 4 spelled right');
      assert.equal(await text(pg, '#p-dline'), '2 on the first try, 1 with a hint');
      assert.match(await text(pg, '#p-rightchips'), /^Spelled right:/);
      assert.equal(await pg.$$eval('#p-review th', t => t.map(x => x.textContent).join()), 'Word,You typed,Tip');
      assert.match(await text(pg, '#p-rbody'), /Right with 1 hint.*Comes back soon to try without hints/);
      assert.equal(await text(pg, '#p-dsub'), 'The words you missed come back in your next rounds. Each time, they get a little easier.');
      // A one-word round: nothing else to move on to, so the way on is Finish round. "Close." only for a near retype.
      await pg.evaluate(() => startRound(['embarrass'], 'word'));
      await pg.fill('#p-in', 'embaras'); await pg.press('#p-in', 'Enter');
      for (let k = 0; k < 2; k++) { await pg.click('#p-hide'); await pg.fill('#p-in', 'embarass'); await pg.press('#p-in', 'Enter'); }
      assert.equal(await text(pg, '#p-fb .verdict'), 'Close. Look once more, or finish the round. It comes back in your next rounds.');
      assert.equal(await text(pg, '#p-moveon'), 'Finish round');
      await pg.click('#p-hide'); await pg.fill('#p-in', 'qqq'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Not yet. Look once more, or finish the round. It comes back in your next rounds.', 'a far guess is never "Close."');
      await pg.click('#p-moveon');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.equal(await text(pg, '#p-retry'), 'Practice this word again now', 'Finish round ends the round; the word is offered again');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'p-retry');
      await pg.click('#p-retry');
      await pg.fill('#p-in', 'embarrass'); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      await pg.waitForSelector('#p-done:not([hidden])');
      // Right last time (today): no Fixed it, even though it was missed on an earlier day.
      await pg.evaluate(() => startRound(['rhythm'], 'word'));
      await pg.fill('#p-in', 'rhythm'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Correct', 'Fixed it only right after a miss');
      await ctx.close();
    });

    await check('encouragement: after 3 misses in a row, one calm line and a mastered word next (order only)', async () => {
      const { rows } = sampleLog({ P: 4 }); // 4 mastered, so one is always left to pull forward
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      const list = ['liaison', 'millennium', 'conscientious', 'embarrass', 'receive', 'believe', ...rows.filter(r => r.ok).map(r => r.w).filter((w, i, a) => a.indexOf(w) === i)];
      await pg.evaluate(l => startRound(l, 'list'), list);
      for (let k = 0; k < 3; k++) { await pg.click('#p-skip'); await pg.click('#p-hide'); await pg.fill('#p-in', await pg.evaluate(() => window.__spoken.at(-1).split('.')[0])); await pg.press('#p-in', 'Enter'); await pg.click('#p-next'); }
      const next = await pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
      assert.ok(['necessary', 'rhythm', 'separate', 'accommodate'].includes(next), `a mastered word comes next (${next})`);
      assert.match(await text(pg, '#p-ctx'), /These are some of the hardest words in English\. Slower and Hint are here if you want them\./);
      assert.equal(await pg.$$eval('#p-dots i', d => d.length), list.length + 3, 'nothing added or taken away (3 missed words come back once each)');
      await ctx.close();
    });

    await check('encouragement: Welcome back after 5 days away, without saying how many', async () => {
      const { rows } = sampleLog({ P: 4 }); // last practice 53 days ago
      const { ctx, pg } = await freshPage({ 'sb.log': rows });
      assert.equal(await text(pg, '#p-title'), 'Welcome back');
      assert.match(await text(pg, '#p-plan'), /^Your words are right where you left them\. This round: /);
      await pg.click('label:has([name=psize][value="5"])');
      await pg.click('#p-go');
      assert.equal(await text(pg, '#p-count'), '1 of 5', 'warm-ups stay within the round size');
      await ctx.close();
    });

    await check('privacy: a round, a Daily five and its share, a Sprint, the Wordbook, Progress and the Anki dialog request nothing new', async () => {
      const { rows } = sampleLog({ P: 21 });
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`requests: ${e.message}`));
      const seen = [];
      pg.on('request', r => seen.push(r.url()));
      await pg.clock.setFixedTime(new Date(2027, 0, 12, 10));
      await pg.addInitScript(r => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1, sprintRevealed: 1, badgesIntro: 1 })); localStorage.setItem('sb.log', JSON.stringify(r)); window.__spoken = []; if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text); Object.defineProperty(navigator, 'share', { value: undefined }); }, rows);
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      const say = () => pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
      await pg.click('label:has([name=psize][value="5"])'); await pg.click('#p-go');
      for (let i = 0; i < 5; i++) { await pg.fill('#p-in', await say()); await pg.press('#p-in', 'Enter'); await pg.click('#p-next'); }
      await pg.waitForSelector('#p-done:not([hidden])');
      await pg.click('#d-play');
      for (let i = 0; i < 5; i++) { await pg.fill('#p-in', await say()); await pg.press('#p-in', 'Enter'); await pg.click('#p-next'); }
      await pg.waitForSelector('#p-done:not([hidden])');
      await pg.click('#d-share'); await pg.waitForFunction(() => /Copied/.test(document.getElementById('d-msg')?.textContent || ''));
      await pg.click('[data-sprint="0"]'); await pg.waitForFunction(() => document.getElementById('sp-count').textContent === '' && window.__spoken?.length);
      await pg.fill('#sp-in', await say()); await pg.press('#sp-in', 'Enter');
      await pg.click('#sp-end');
      await pg.click('#tab-wordbook'); await pg.click('#wb-anki'); await pg.click('#a-close');
      await pg.click('#tab-progress'); await pg.click('#tab-lookup'); await pg.click('#tab-practice');
      const own = new URL(url).host, ok = u => { const h = new URL(u).host; return h === own || h === 'fonts.googleapis.com' || h === 'fonts.gstatic.com' || u.startsWith('data:') || u.startsWith('blob:'); };
      assert.deepEqual(seen.filter(u => !ok(u)), [], 'requests to other hosts');
      // The guard itself works: a request anywhere else is seen.
      await pg.evaluate(() => fetch('https://example.invalid/probe').catch(() => {}));
      await pg.waitForTimeout(200);
      assert.ok(seen.some(u => !ok(u)), 'the request recorder would catch a new outside request');
      await ctx.close();
    });

    // Family-friendly words: the sample words come from the data file, so the test doesn't spell them out.
    const matureList = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'mature-words.json'), 'utf8')).mature;
    const dictWords = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'dict.json'), 'utf8')));
    const mw = matureList.find(w => w.length >= 4 && /[^aeiouy]$/.test(w)), mw2 = matureList.find(w => w !== mw && w.length >= 4), mwd = matureList.find(w => dictWords.has(w));

    await check('family-friendly words: whole words and endings only; the 500 and Daily five lists have none', async () => {
      const { ctx, pg } = await freshPage();
      const r = await pg.evaluate(([a]) => [a, a + 's', a + 'ed', a + 'ing', a + a.at(-1) + 'ing', a.toUpperCase(), `the ${a} word`].map(isMature), [mw]);
      assert.deepEqual(r, [true, true, true, true, true, true, true], 'the word, its endings, any case, inside a phrase');
      assert.deepEqual(await pg.evaluate(() => ['assess', 'cocktail', 'Dickens', 'scrap', 'therapist', 'passes', 'title', 'class', 'hello', 'necessary', 'spices', 'spiced', 'cumin', 'cocked', 'swanky', 'sniggering', 'Scunthorpe', 'summa cum laude'].filter(isMature)), [], 'innocent words that contain one');
      const lists = ['words500.json', 'daily-words.json'].flatMap(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')));
      assert.deepEqual(await pg.evaluate(l => l.filter(isMature), lists), [], 'Letterwise\'s own lists stay clean');
      await ctx.close();
    });

    await check('family-friendly words: on by default, a look-up shows the hint (no way off from there), turning it off asks first', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', mw); await pg.press('#l-guess', 'Enter');
      assert.equal(await text(pg, '#l-sugg'), "That word isn't shown, because Family-friendly words is on.");
      assert.equal(await pg.$('#l-sugg button'), null, 'no Settings button next to the hidden word');
      assert.equal(await pg.isVisible('#l-result'), false, 'the word is not shown');
      await pg.evaluate(w => showLookup([w]), mw); // a spoken one, too
      assert.equal(await pg.isVisible('#l-result'), false);
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups') || '[]').length), 0, 'nothing logged');
      assert.ok(!(await pg.evaluate(w => suggest(w), mwd)).some(x => x.toLowerCase() === mwd), 'a listed dictionary word is never suggested');
      assert.match(await pg.evaluate(w => { showLookup([w]); return document.getElementById('l-sugg').textContent; }, `${mw} word`), /isn't shown/, 'several heard words with one hidden: the hint, not the rest');
      await pg.evaluate(() => showLookup(['rhythm']));
      assert.equal(await pg.$('#l-hidden'), null, 'the hint clears for the next word');
      await pg.click('#gear');
      assert.equal(await pg.isChecked('#o-family'), true, 'on by default');
      await pg.click('#o-family');
      assert.equal(await pg.isChecked('#o-family'), true, 'still on until confirmed');
      assert.equal(await pg.isVisible('#o-familyconfirm'), true, 'turning it off asks first');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'o-familykeep', 'the safe choice has focus');
      await pg.click('#o-familykeep');
      assert.equal(await pg.isChecked('#o-family'), true, 'Keep them hidden leaves it on');
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts') || '{}').familyWords), undefined, 'nothing saved');
      await pg.click('#o-family'); await pg.click('#o-familyoff');
      assert.equal(await pg.isChecked('#o-family'), false, 'Show them turns it off');
      await pg.click('#o-done');
      await pg.evaluate(w => showLookup([w]), mw);
      assert.equal(await pg.isVisible('#l-result'), true, 'off: the word is shown');
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts')).familyWords), false, 'the choice is saved');
      await ctx.close();
    });

    await check('family-friendly words: history keeps them, but practice, the Wordbook, reminders, Anki, shares and Siri leave them out', async () => {
      const t = Date.now() - 3 * 864e5, row = (w, ok) => ({ t, w, typed: ok ? w : w + 'x', ok, type: ok ? '' : 'Extra letter', hints: 0 });
      const { ctx, pg } = await freshPage({ 'sb.log': [row(mw, false), row('rhythm', false)], 'sb.lookups': [{ t, w: mw2, ok: false, mode: 'quick' }] });
      const check1 = await pg.evaluate(([a, b]) => ({ review: toReview().some(o => o.w === a), round: buildRound(20).words.includes(a), quiz: reminderQuiz().some(q => q.answer === a), lookupInPool: pool().includes(b), lookupInRound: buildRound(20).words.includes(b), kept: JSON.parse(localStorage.getItem('sb.log')).some(r => r.w === a) }), [mw, mw2]);
      assert.deepEqual(check1, { review: false, round: false, quiz: false, lookupInPool: false, lookupInRound: false, kept: true });
      assert.equal(await pg.evaluate(w => speechHints().includes(w), mw), false, 'not a speech hint');
      await pg.click('#tab-wordbook');
      assert.deepEqual(await pg.$$eval('#wordbook [data-word]', b => [...new Set(b.map(x => x.dataset.word))]), ['rhythm'], 'the Wordbook shows only rhythm');
      await pg.click('#tab-lookup');
      assert.equal(await pg.$$eval('#l-recent [data-recent]', b => b.length), 0, 'not in Recent look-ups');
      await pg.click('#tab-wordbook'); await pg.click('#wb-anki'); await pg.selectOption('#a-which', 'both');
      assert.match(await text(pg, '#a-count'), /from 1 word\./, 'Anki: rhythm only');
      await pg.click('#a-close');
      await pg.evaluate(w => { runAction({ type: 'shared', word: w }); runAction({ type: 'looked-up', word: w }); }, mw);
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups')).length), 1, 'a shared or Siri word is not added');
      // Off: everything comes back.
      await pg.evaluate(() => setFamily(false));
      assert.deepEqual(await pg.evaluate(([a, b]) => [toReview().some(o => o.w === a), pool().includes(b), speechHints().includes(a), reminderQuiz().some(q => q.answer === a)], [mw, mw2]), [true, true, true, true]);
      await pg.click('#tab-wordbook');
      assert.ok(await pg.$$eval('#wordbook [data-word]', (b, a) => b.some(x => x.dataset.word === a), mw), 'off: back in the Wordbook');
      await ctx.close();
    });

    // British spellings (slice 13).
    const UKD = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'uk-spellings.json'), 'utf8'));
    await check('British spellings: the data has the pairs it needs and none of the traps', async () => {
      const all = { ...UKD.pairs }, has = (sec, us, uk) => sec === 'senses' ? UKD.senses[us]?.f === uk : (UKD[sec][us] || []).includes(uk);
      for (const [us, fs] of Object.entries(all)) { assert.equal(us, us.toLowerCase()); for (const f of fs) { assert.equal(f, f.toLowerCase()); assert.notEqual(f, us); } }
      const need = [['pairs', 'color', 'colour'], ['pairs', 'center', 'centre'], ['pairs', 'centered', 'centred'], ['pairs', 'favorite', 'favourite'], ['pairs', 'neighborly', 'neighbourly'],
        ['pairs', 'behavioral', 'behavioural'], ['pairs', 'savory', 'savoury'], ['pairs', 'organization', 'organisation'], ['pairs', 'organize', 'organise'], ['pairs', 'realize', 'realise'],
        ['pairs', 'analyze', 'analyse'], ['pairs', 'recognizable', 'recognisable'], ['pairs', 'emphasize', 'emphasise'], ['pairs', 'synthesize', 'synthesise'], ['pairs', 'traveled', 'travelled'],
        ['pairs', 'counselor', 'counsellor'], ['pairs', 'medalist', 'medallist'], ['pairs', 'jewelry', 'jewellery'], ['pairs', 'defense', 'defence'], ['pairs', 'gray', 'grey'], ['pairs', 'kilometer', 'kilometre'],
        ['pairs', 'maneuver', 'manoeuvre'], ['pairs', 'labor', 'labour'], ['senses', 'tire', 'tyre'], ['senses', 'tires', 'tyres'], ['senses', 'meters', 'metres'], ['senses', 'practice', 'practise'],
        ['both', 'judgment', 'judgement'], ['both', 'catalog', 'catalogue'], ['both', 'canceled', 'cancelled']];
      for (const [sec, us, uk] of need) assert.ok(has(sec, us, uk), `${us} > ${uk} in ${sec}`);
      const traps = [['for', 'four'], ['tor', 'tour'], ['prize', 'prise'], ['prized', 'prised'], ['prizes', 'prises'], ['size', 'sise'], ['sized', 'sised'], ['filed', 'filled'], ['tiled', 'tilled'],
        ['piled', 'pilled'], ['filer', 'filler'], ['timber', 'timbre'], ['parameter', 'parametre'], ['error', 'errour'], ['honorary', 'honourary'], ['humorous', 'humourous'], ['laborious', 'labourious'],
        ['scoring', 'scouring'], ['poring', 'pouring'], ['donut', 'doughnut']];
      for (const [us, uk] of traps) assert.ok(!(UKD.pairs[us] || []).includes(uk) && UKD.senses[us]?.f !== uk && !(UKD.both[us] || []).includes(uk), `never ${us} > ${uk}`);
    });

    await check('British spellings: right in a round, with a note that waits; counted, summarised, and in Sprint, Learn and reminders', async () => {
      const { ctx, pg } = await freshPage();
      await pg.evaluate(() => startRound(['color']));
      await pg.fill('#p-in', 'colour'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Right, in British spelling', 'the same headline as an American answer in British mode');
      assert.match(await text(pg, '#p-fb'), /colour is the British and Canadian spelling\. Letterwise uses American spelling: color\./);
      await pg.waitForTimeout(1400);
      assert.ok(await visible(pg, '#p-next') && /British and Canadian spelling/.test(await text(pg, '#p-fb')), 'a spelling note does not move on by itself');
      const row = await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')).at(-1));
      assert.deepEqual([row.w, row.typed, row.ok], ['color', 'colour', true], 'logged as right, with what was typed');
      await pg.waitForTimeout(450); await pg.click('#p-next');
      assert.match(await text(pg, '#p-rightchips'), /British and Canadian spellings accepted: colour \(color\)\./);
      await pg.evaluate(() => startRound(['tire']));
      await pg.fill('#p-in', 'tyre'); await pg.press('#p-in', 'Enter');
      assert.match(await text(pg, '#p-fb'), /Tyre is the British spelling, for a wheel\. Letterwise uses: tire\./, 'a sense pair names the sense');
      // Only British kinds in the summary; a wrong spelling is still wrong.
      assert.deepEqual(await pg.evaluate(() => [spellingVariant('judgement', 'judgment')?.kind, spellingVariant('color', 'colour')?.kind, spellingVariant('colur', 'color'), spellingVariant('four', 'for'), spellingVariant('Colour', 'color')?.kind]), ['both', 'american', null, null, 'british']);
      // After a miss, the retype accepts it too.
      await pg.evaluate(() => startRound(['favorite']));
      await pg.fill('#p-in', 'favrite'); await pg.press('#p-in', 'Enter');
      await pg.click('#p-hide'); await pg.fill('#p-in', 'favourite'); await pg.press('#p-in', 'Enter');
      assert.match(await text(pg, '#p-fb'), /favourite is the British and Canadian spelling/);
      // Learn mode, reminders, and the reminder question carries the other spellings.
      assert.equal(await pg.evaluate(() => { runAction({ type: 'answered', word: 'center', typed: 'centre' }); return JSON.parse(localStorage.getItem('sb.log')).at(-1).ok; }), true, 'a reminder answer counts');
      assert.deepEqual(await pg.evaluate(() => withAlt({ ask: 'x', answer: 'color' }).alt), ['colour']);
      assert.equal(await pg.evaluate(() => 'alt' in withAlt({ ask: 'x', answer: 'rhythm' })), false, 'no alt key when there is none');
      await ctx.close();
    });

    await check('British spellings: one-way forms, odd words, Canadian notes, Learn mode and Fixed it', async () => {
      const t0 = Date.now() - 3 * 864e5;
      const { ctx, pg } = await freshPage({ 'sb.log': [{ t: t0, w: 'color', typed: 'colr', ok: false, type: 'Missing letter', hints: 0 }] });
      assert.deepEqual(await pg.evaluate(() => [spellingVariant('analyses', 'analyzes')?.kind, spellingVariant('analyzes', 'analyses'), acceptedForms('analyses').includes('analyzes')]), ['british', null, false], '"analyses" is also the plural of analysis');
      assert.deepEqual(await pg.evaluate(() => [spellingVariant('constructor', 'toString'), spellingVariant('x', 'constructor'), acceptedForms('constructor')]), [null, null, []], 'Object.prototype names never crash');
      assert.match(await pg.evaluate(() => variantNote(spellingVariant('COLOUR', 'color'), 'COLOUR', 'color')), /^colour is the British and Canadian spelling\./, 'Canada too, and not in caps');
      assert.match(await pg.evaluate(() => variantNote(spellingVariant('organise', 'organize'), 'organise', 'organize')), /^organise is the British spelling\./, 'Canada uses -ize');
      // An earlier miss, then the British spelling on a later day: Fixed it, with the note.
      await pg.evaluate(() => startRound(['color']));
      await pg.fill('#p-in', 'colour'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Fixed it');
      assert.match(await text(pg, '#p-fb'), /You missed this one last time\.\s*colour is the British and Canadian spelling/);
      // Canada shares -our and -re, not tyre, kerb, aeroplane or -ise; the "both" note names the American form when the word is the other one.
      assert.deepEqual(await pg.evaluate(() => ['tyre', 'kerb', 'aeroplane', 'programme', 'organise', 'analyses'].filter(f => UK_CA_HAS(f))), []);
      assert.equal(await pg.evaluate(() => variantNote(spellingVariant('judgment', 'judgement'), 'judgment', 'judgement')), 'judgment is the spelling Letterwise uses.');
      // A British answer on the retype after a miss reaches the summary; mixed Canadian and not says British only.
      await pg.evaluate(() => startRound(['theater']));
      await pg.fill('#p-in', 'theatr'); await pg.press('#p-in', 'Enter'); await pg.click('#p-hide');
      await pg.fill('#p-in', 'theatre'); await pg.press('#p-in', 'Enter'); await pg.waitForTimeout(450); await pg.click('#p-next');
      await pg.fill('#p-in', 'theater'); await pg.press('#p-in', 'Enter'); await pg.waitForTimeout(1300); // the missed word comes back once
      assert.match(await text(pg, '#p-rightchips'), /British and Canadian spellings accepted: theatre \(theater\)\./, 'the retype after a miss counts in the summary');
      await pg.evaluate(() => startRound(['organize']));
      await pg.fill('#p-in', 'organise'); await pg.press('#p-in', 'Enter'); await pg.waitForTimeout(450); await pg.click('#p-next');
      assert.match(await text(pg, '#p-rightchips'), /^(?!.*Canadian).*British spellings accepted: organise \(organize\)\./s, 'Canada writes organize');
      // Learn mode.
      await pg.click('#tab-lookup');
      await pg.evaluate(() => showLookup(['center'])); // Learn is the default mode
      await pg.fill('#l-in', 'centre'); await pg.press('#l-in', 'Enter');
      assert.match(await text(pg, '#l-verdict'), /^Yes\. That's the British and Canadian spelling; in American English it's center\./);
      await ctx.close();
    });

    await check('British spellings: a British word searched or shared leads to the American one', async () => {
      const { ctx, pg } = await freshPage();
      await pg.waitForLoadState('networkidle'); // the dictionary is loaded
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'colour'); await pg.press('#l-guess', 'Enter');
      assert.match(await text(pg, '#l-sugg'), /colour is the British and Canadian spelling\. Letterwise uses American spelling: color\./);
      assert.equal(await pg.$eval('#l-sugg [data-sugg]', b => b.dataset.sugg), 'color', 'the American word comes first');
      await pg.evaluate(() => runAction({ type: 'shared', word: 'colour' }));
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups')).at(-1).w), 'color', 'added as the American word');
      await pg.evaluate(() => noteBritishShared([['colour', 'color']]));
      assert.match(await text(pg, '#l-sugg'), /Shared "colour": added as color, the American spelling Letterwise uses\./);
      await ctx.close();
    });

    // Clearer word endings (slice 14).
    const WEAK = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'endings.json'), 'utf8'));
    const HINTS_D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'hints.json'), 'utf8'));
    await check('clearer endings: the endings data follows its rules', async () => {
      const lists = new Set(['words500.json', 'daily-words.json'].flatMap(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'))));
      for (const [w, e] of Object.entries(WEAK)) {
        assert.ok(lists.has(w), `${w} is a practice or Daily five word`);
        assert.ok(Array.isArray(e.near) && e.near.length, `${w} has near words`);
        if (HINTS_D[w]) { assert.equal(e.as, undefined, `${w} has a hint: hints.json's phrase is spoken, so no "as"`); continue; }
        assert.ok(e.as.split(' ').includes(w) && e.as === e.as.toLowerCase() && e.as.split(' ').length <= 6, `${w}: "${e.as}" holds the word, lowercase, at most 6 words`);
        for (const n of e.near) assert.ok(!e.as.split(' ').includes(n), `${w}: the phrase doesn't hold ${n}`);
      }
      for (const w of ['twelfth', 'privileged', 'assistance']) assert.ok(WEAK[w]?.as, `${w} (reported by a tester) has a phrase`);
    });

    await check('clearer endings: the voice order picks the clearest US voice, never a novelty, foreign or offline network one', async () => {
      const { ctx, pg } = await freshPage();
      const pick = (vs, chosen = '', online = true) => pg.evaluate(([vs, chosen, online]) => pickVoiceFrom(vs, chosen, online)?.name ?? null, [vs, chosen, online]);
      const v = (name, lang = 'en-US', localService = true, voiceURI = name) => ({ name, lang, localService, voiceURI });
      const macChrome = [v('Samantha'), v('Eddy (English (United States))'), v('Fred'), v('Google US English', 'en-US', false), v('Google UK English Female', 'en-GB', false)];
      assert.equal(await pick(macChrome), 'Google US English', 'Mac Chrome: Google beats compact Samantha when online');
      assert.equal(await pick(macChrome, '', false), 'Samantha', 'offline: never a network voice');
      assert.equal(await pick([...macChrome, v('Ava', 'en-US', true, 'com.apple.voice.enhanced.en-US.Ava')]), 'Ava', 'Safari: Enhanced shows only in voiceURI, and a local Enhanced voice wins');
      assert.equal(await pick([v('Thomas (Premium)', 'fr-FR'), v('Samantha')]), 'Samantha', 'never a non-English voice, even Premium');
      const edge = [v('Microsoft David - English (United States)'), v('Microsoft Zira - English (United States)'), v('Microsoft Adri Online (Natural) - Afrikaans (South Africa)', 'af-ZA', false), v('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false)];
      assert.equal(await pick(edge), 'Microsoft Aria Online (Natural) - English (United States)', 'Edge: the US online Natural voice, not Afrikaans, not David');
      assert.equal(await pick([v('Microsoft David - English (United States)'), v('Google US English', 'en-US', false)]), 'Google US English', 'Windows Chrome');
      assert.equal(await pick([v('English United States', 'en_US'), v('English United Kingdom', 'en_GB')]), 'English United States', 'Android Chrome writes en_US');
      assert.equal(await pick([v('Bubbles'), v('Zarvox')]), null, 'novelty voices only: none');
      assert.equal(await pick(macChrome, 'Samantha'), 'Samantha', 'the user\'s choice wins');
      assert.equal(await pick(macChrome, 'Fred'), 'Samantha', 'a chosen novelty voice (no longer listed) is ignored, and device voices only');
      assert.equal(await pick(macChrome, 'Uninstalled voice'), 'Samantha', 'a chosen voice that is gone: device voices only');
      assert.equal(await pick(macChrome, 'Google US English', false), 'Samantha', 'a chosen network voice is skipped offline');
      await ctx.close();
    });

    await check('clearer endings: Slower says the word then its phrase; an answer cuts the chain; a near word earns one replay', async () => {
      const { ctx, pg } = await freshPage();
      await pg.evaluate(() => startRound(['privileged']));
      await pg.evaluate(() => { window.__spoken = []; speechSynthesis.speak = u => { window.__spoken.push(u.text); setTimeout(() => u.onend?.(), 5); }; });
      await pg.click('#p-slow'); await pg.waitForTimeout(150);
      assert.deepEqual(await pg.evaluate(() => window.__spoken), ['privileged', 'As in: a privileged few.']);
      // A held first part, then an answer: when part one finally ends, the phrase never comes.
      await pg.evaluate(() => { window.__spoken = []; window.__held = null; speechSynthesis.speak = u => { window.__spoken.push(u.text); window.__held = u; }; });
      await pg.click('#p-slow');
      await pg.evaluate(() => { window.__first = window.__held; });
      assert.equal(await pg.evaluate(() => window.__first?.text), 'privileged', 'part one is speaking');
      for (const end of ['answer', 'End round']) {
        await pg.evaluate(() => startRound(['acquaintance']));
        await pg.evaluate(() => { window.__spoken = []; window.__held = null; });
        await pg.click('#p-slow');
        await pg.evaluate(() => { window.__first = window.__held; });
        if (end === 'answer') { await pg.fill('#p-in', 'acquaintance'); await pg.press('#p-in', 'Enter'); } else await pg.click('#p-end');
        await pg.evaluate(() => { window.__spoken = []; window.__first.onend(); });
        await pg.waitForTimeout(50);
        assert.ok(!(await pg.evaluate(() => window.__spoken)).includes('As in: an old acquaintance.'), `${end} ends the chain`);
      }
      const logLen = await pg.evaluate(() => { startRound(['privileged']); return JSON.parse(localStorage.getItem('sb.log') || '[]').length; });
      await pg.fill('#p-in', 'privilege'); await pg.press('#p-in', 'Enter');
      // The near word: one replay, nothing logged yet.
      assert.equal(await text(pg, '#p-fb .verdict'), "That's a different word: privilege. Listen to the ending.");
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log') || '[]').length), logLen, 'nothing recorded on the first try');
      await pg.click('#p-hintbtn');
      assert.match(await text(pg, '#p-hintview'), /10 letters/, 'Hint still starts at its first step');
      await pg.fill('#p-in', 'privileged'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Got it, with hints', 'a hint plus the replay');
      const row = await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')).at(-1));
      assert.deepEqual([row.ok, row.hints], [true, 2], 'the replay counts as one hint');
      // Without a hint, and never in the Daily five.
      await pg.evaluate(() => startRound(['twelfth']));
      await pg.fill('#p-in', 'twelve'); await pg.press('#p-in', 'Enter');
      await pg.fill('#p-in', 'twelfth'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Got it, after a replay (counts as a hint)');
      // A wrong second try is one miss; Skip after the replay leaves no phantom hint; a requeued word gets no second replay.
      const before = await pg.evaluate(() => { startRound(['privileged']); return JSON.parse(localStorage.getItem('sb.log') || '[]').length; });
      await pg.fill('#p-in', 'privilege'); await pg.press('#p-in', 'Enter');
      await pg.fill('#p-in', 'privilage'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Not quite');
      assert.deepEqual(await pg.evaluate(n => JSON.parse(localStorage.getItem('sb.log')).slice(n).map(r => [r.typed, r.ok]), before), [['privilage', false]], 'one miss, recorded once');
      await pg.click('#p-hide'); await pg.fill('#p-in', 'privileged'); await pg.press('#p-in', 'Enter'); await pg.waitForTimeout(450); await pg.click('#p-next');
      await pg.fill('#p-in', 'privilege'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Not quite', 'the requeued word gets no second replay');
      await pg.evaluate(() => startRound(['twelfth']));
      await pg.fill('#p-in', 'twelve'); await pg.press('#p-in', 'Enter');
      await pg.click('#p-skip'); await pg.click('#p-hide');
      await pg.fill('#p-in', 'twelfth'); await pg.press('#p-in', 'Enter'); await pg.waitForTimeout(450); await pg.click('#p-next');
      await pg.fill('#p-in', 'twelfth'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Correct', 'after a skip, the word that comes back has no replay hint');
      await pg.evaluate(() => startRound(['twelfth'], 'daily'));
      await pg.fill('#p-in', 'twelve'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Not quite', 'the Daily five has no replay');
      await ctx.close();
    });

    await check('clearer endings: a voice that fails moves to the next once; a cancel never does; online voices step aside together', async () => {
      const { ctx, pg } = await freshPage();
      const used = await pg.evaluate(async () => {
        // Plain stand-ins: the real SpeechSynthesisUtterance only takes real voices.
        window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
        const mk = (name, localService) => ({ name, lang: 'en-US', localService, voiceURI: name });
        const vs = [mk('Microsoft David - English (United States)', true), mk('Microsoft Aria Online (Natural) - English (United States)', false), mk('Microsoft Jenny Online (Natural) - English (United States)', false)];
        speechSynthesis.getVoices = () => vs;
        const log = [];
        speechSynthesis.cancel = () => {};
        speechSynthesis.speak = u => { log.push([u.text, u.voice?.name]); setTimeout(() => u.voice?.localService === false ? u.onerror({ error: 'network' }) : u.onend(), 5); }; // a firewall: online voices can't be reached
        pickVoice();
        await sayText('one'); await sayText('two');
        const interrupted = [];
        speechSynthesis.speak = u => { interrupted.push(u.voice?.name); setTimeout(() => u.onerror({ error: 'interrupted' }), 5); };
        await sayText('three'); await sayText('four');
        return { log, interrupted };
      });
      assert.deepEqual(used.log.map(x => x[1]), ['Microsoft Aria Online (Natural) - English (United States)', 'Microsoft David - English (United States)', 'Microsoft David - English (United States)'],
        'Aria fails: the same word on David, and the next word starts on David (all online voices set aside, not Jenny)');
      assert.deepEqual(used.interrupted, ['Microsoft David - English (United States)', 'Microsoft David - English (United States)'], 'a cancel ("interrupted") keeps the voice');
      await ctx.close();
    });

    await check('clearer endings: the Hard to hear? link opens steps for this device and can be turned off', async () => {
      const { ctx, pg } = await freshPage();
      await pg.evaluate(() => startRound(['necessary']));
      assert.ok(await visible(pg, '#p-hard'));
      await pg.click('#p-hard');
      await pg.waitForSelector('#hard[open]');
      assert.match(await text(pg, '#hard-voice'), /^Letterwise is using: /);
      assert.ok((await text(pg, '#hard-steps')).length > 10);
      await pg.click('#hard-close'); await pg.waitForTimeout(50);
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'p-in', 'back to the answer box');
      await pg.click('#p-hard'); await pg.click('#hard-off');
      assert.equal(await visible(pg, '#p-hard'), false, 'Don\'t show again hides it');
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts')).hardOff), true, 'and is saved');
      await ctx.close();
    });

    await check('keyboard up on a phone: compact practice, Hear and Check above the keyboard, header back after', async () => {
      const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.evaluate(() => startRound(['necessary']));
      await pg.focus('#p-in');
      await pg.setViewportSize({ width: 393, height: 470 }); // the keyboard takes the bottom (the page shrinks, as in the apps)
      await pg.waitForFunction(() => document.documentElement.classList.contains('kb'));
      assert.equal(await pg.isVisible('header'), false, 'no header while typing');
      const inView = id => pg.evaluate(id => { const r = document.getElementById(id).getBoundingClientRect(), h = visualViewport.height; return r.top >= 0 && r.bottom <= h; }, id);
      for (const id of ['p-count', 'p-say', 'p-slow', 'p-in', 'p-check']) assert.ok(await inView(id), `${id} is above the keyboard`);
      await pg.$eval('#p-in', e => e.blur());
      await pg.setViewportSize({ width: 393, height: 852 });
      await pg.waitForFunction(() => !document.documentElement.classList.contains('kb'));
      assert.equal(await pg.isVisible('header'), true, 'the header is back');
      // A small phone with a hint open: the card is taller than the space, so the answer box and Check win over the card's top.
      await pg.setViewportSize({ width: 375, height: 667 });
      await pg.focus('#p-in');
      await pg.setViewportSize({ width: 375, height: 400 });
      await pg.waitForFunction(() => document.documentElement.classList.contains('kb'));
      await pg.evaluate(() => { hint(); hint(); }); // the hint grows the card while the keyboard is up (no focus or resize event)
      await pg.waitForTimeout(300);
      for (const id of ['p-in', 'p-check']) assert.ok(await inView(id), `${id} stays above the keyboard with a hint open`);
      // A small Android phone: the page ends at the keyboard and becomes wider than tall, and is still portrait.
      await pg.$eval('#p-in', e => e.blur());
      await pg.setViewportSize({ width: 360, height: 640 });
      await pg.waitForFunction(() => !document.documentElement.classList.contains('kb'));
      // (A real phone stays portrait; Chromium's emulation would call a wider-than-tall page landscape.)
      await pg.evaluate(() => Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary', configurable: true }));
      await pg.focus('#p-in');
      await pg.setViewportSize({ width: 360, height: 330 });
      await pg.waitForFunction(() => document.documentElement.classList.contains('kb'), null, { timeout: 3000 });
      for (const id of ['p-in', 'p-check']) assert.ok(await inView(id), `${id} is above the keyboard on a small phone`);
      // Look up's Learn box.
      await pg.$eval('#p-in', e => e.blur());
      await pg.setViewportSize({ width: 393, height: 852 });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { document.getElementById('statusbar').style.height = '40px'; showLookup(['necessary']); }); // a phone's status bar strip
      await pg.focus('#l-in');
      await pg.setViewportSize({ width: 393, height: 470 });
      await pg.waitForFunction(() => document.documentElement.classList.contains('kb'));
      await pg.waitForTimeout(250);
      for (const id of ['l-word', 'l-in', 'l-check']) assert.ok(await inView(id), `${id} is above the keyboard in Look up (the word to copy too)`);
      assert.ok(await pg.evaluate(() => document.getElementById('l-word').getBoundingClientRect().top >= 40), 'the word is not under the status bar strip');
      await ctx.close();
    });

    await check('a missed long word: the study view fits on a phone without scrolling, Hide above the tab bar', async () => {
      for (const [width, height, scale] of [[393, 852, 1], [412, 915, 1.18]]) {
        const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
        const pg = await ctx.newPage();
        await pg.addInitScript(s => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1, scale: s })), scale);
        await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
        await pg.evaluate(() => { startRound(['responsibility']); document.getElementById('p-in').value = 'responsibilty'; check(); });
        const r = await pg.evaluate(() => { scrollTo(0, 0); const b = document.getElementById('p-hide').getBoundingClientRect(), t = document.getElementById('tabs').getBoundingClientRect(); return { hide: b.bottom, tabs: t.top, verdict: document.querySelector('#p-fb .verdict').getBoundingClientRect().top }; });
        assert.ok(r.hide <= r.tabs && r.verdict >= 0, `${width}x${height} at text ${scale}: Hide ends at ${Math.round(r.hide)}, tab bar at ${Math.round(r.tabs)}`);
        assert.equal(await pg.isVisible('#p-say'), false, 'the big Hear button makes way while studying');
        assert.ok(await pg.isVisible('#p-spell') && await pg.isVisible('#p-shear'), 'Spell it out stays, and a small Hear button');
        await pg.click('#p-hide');
        assert.ok(await pg.isVisible('#p-say'), 'and comes back for the retype');
        await ctx.close();
      }
    });

    await check('a miss checked with the keyboard up: once it goes down, Hide is above the tab bar', async () => {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })));
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary', configurable: true }); startRound(['responsibility']); });
      await pg.focus('#p-in');
      await pg.setViewportSize({ width: 375, height: 380 }); // the keyboard is up
      await pg.waitForFunction(() => document.documentElement.classList.contains('kb'));
      await pg.evaluate(() => { document.getElementById('p-in').value = 'responsibilty'; check(); }); // focus moves to Hide
      await pg.waitForTimeout(80);
      await pg.setViewportSize({ width: 375, height: 667 }); // and the keyboard goes down
      await pg.waitForTimeout(1000);
      const r = await pg.evaluate(() => ({ hide: document.getElementById('p-hide').getBoundingClientRect().bottom, tabs: document.getElementById('tabs').getBoundingClientRect().top, kb: document.documentElement.classList.contains('kb') }));
      assert.ok(!r.kb && r.hide <= r.tabs, `Hide ends at ${Math.round(r.hide)}, tab bar at ${Math.round(r.tabs)}`);
      await ctx.close();
    });

    // Removing look-ups and history (core #7).
    const rmSeed = () => { const now = Date.now(), d = 864e5; return {
      'sb.log': [{ t: now - 3 * d, w: 'rhythm', typed: 'rythm', ok: false, type: 'Missing letter', hints: 0 }, { t: now - 2 * d, w: 'rhythm', typed: 'rhythm', ok: true, type: '', hints: 0 }],
      'sb.lookups': [{ t: now - 2 * d, w: 'rhythm', ok: false, mode: 'learn' }, { t: now - 2 * 36e5, w: 'zeitgeist', ok: false, mode: 'learn' }, { t: now - 6e5, w: 'gorgeous', ok: true, mode: 'learn' }] }; };
    const ls = (pg, k) => pg.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), k);
    await check('1.3.2 review fixes: Look up replaces the old word, exact words open, outcomes are said (#9)', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('#tab-lookup');
      await pg.evaluate(() => showLookup(['necessary'])); // as heard by voice
      await pg.fill('#l-guess', 'rythm'); await pg.press('#l-guess', 'Enter');
      assert.equal(await pg.isVisible('#l-result'), false, 'the previous word (and its Copy) goes');
      assert.match(await text(pg, '#l-sugg'), /Did you mean:/);
      await pg.waitForFunction(() => /^Did you mean: rhythm/.test(document.getElementById('l-say').textContent));
      assert.equal((await ls(pg, 'sb.lookups')).map(l => l.w).join(), 'necessary', 'the word it replaced is logged once');
      await pg.fill('#l-guess', 'Accommodate'); await pg.press('#l-guess', 'Enter');
      assert.equal(await pg.isVisible('#l-result'), true, 'a real word typed exactly opens its card');
      assert.equal(await text(pg, '#l-word'), 'accommodate');
      assert.equal(await text(pg, '#l-sugg'), '', 'no Did you mean for it');
      await pg.fill('#l-guess', 'quite'); await pg.press('#l-guess', 'Enter');
      assert.equal(await text(pg, '#l-word'), 'quite');
      assert.match(await text(pg, '#l-sugg'), /^Also close:.*quiet/, 'near real words are still offered');
      await pg.fill('#l-guess', 'colour'); await pg.press('#l-guess', 'Enter');
      assert.equal(await pg.isVisible('#l-result'), false, 'a British form still gets its note and the choices');
      assert.match(await text(pg, '#l-sugg'), /British/);
      await pg.evaluate(() => showLookup(['their']));
      await pg.waitForFunction(() => /^their sounds like there and they're\./.test(document.getElementById('l-say').textContent), null, { timeout: 2000 });
      await ctx.close();
    });
    await check('1.3.2 review fixes: a misspelling saved as a look-up never opens as exact; the Undo bar fits a small phone', async () => {
      const { ctx, pg } = await freshPage({ 'sb.lookups': [{ t: Date.now() - 6e5, w: 'seperate', ok: false, mode: 'quick' }, { t: Date.now() - 5e5, w: 'rhythm', ok: false, mode: 'quick' }], 'sb.log': [{ t: Date.now() - 864e5, w: 'rhythm', typed: 'rythm', ok: false, type: 'Missing letter', hints: 0 }] });
      await pg.setViewportSize({ width: 320, height: 640 });
      await pg.click('#tab-lookup');
      await pg.fill('#l-guess', 'seperate'); await pg.press('#l-guess', 'Enter');
      assert.equal(await pg.isVisible('#l-result'), false, 'not shown as a spelling');
      assert.match(await text(pg, '#l-sugg'), /Did you mean:.*separate/);
      await pg.click('#l-edit'); await pg.click('[data-rm="rhythm"]');
      const box = await pg.evaluate(() => { const b = document.getElementById('undobar').getBoundingClientRect(), m = document.getElementById('undo-msg').getBoundingClientRect(), u = document.getElementById('undo-btn').getBoundingClientRect(); return { left: b.left, right: b.right, h: b.height, msg: m.width, btn: u.right }; });
      assert.ok(box.left >= 0 && box.right <= 320 && box.btn <= 320, `inside the screen: ${JSON.stringify(box)}`);
      assert.ok(box.msg > 200 && box.h < 200, `the message gets its own row: ${JSON.stringify(box)}`);
      await ctx.close();
    });
    await check('Send feedback: a mail draft with versions and the kind of device, nothing else (core #5)', async () => {
      const { ctx, pg } = await freshPage({ 'sb.lookups': [{ t: Date.now() - 6e5, w: 'zeitgeist', ok: false, mode: 'quick' }] });
      const href = await pg.$eval('#o-feedback', a => a.href);
      assert.match(href, /^mailto:letterwise@rickychang\.com\?subject=Letterwise%20feedback&body=/);
      const body = decodeURIComponent(href.split('body=')[1]);
      assert.match(body, /Letterwise \d+\.\d+\.\d+ on the web\n.+ on .+$/);
      assert.ok(!/zeitgeist/.test(body), 'no words or history');
      assert.deepEqual(await pg.evaluate(() => [deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15'), deviceKind('Mozilla/5.0 (Linux; Android 15; Pixel 8 Pro) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'), deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')]), ['iPhone, iOS 18.2', 'Android 15', 'Chrome on Mac'], 'no phone model');
      await ctx.close();
    });
    await check('1.3.2 review round 2: Undo restores a finished round\'s summary; the button names its word; hidden words are said', async () => {
      const { ctx, pg } = await freshPage({ 'sb.lookups': [{ t: Date.now() - 6e5, w: 'rhythm', ok: false, mode: 'quick' }] });
      await pg.evaluate(() => startRound(['rhythm', 'separate'], 'list'));
      for (let i = 0; i < 2; i++) {
        const w = await pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
        await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
        await pg.click('#p-hide'); await pg.fill('#p-in', w); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      }
      if (await pg.isVisible('#p-end')) await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      await pg.click('[data-word="rhythm"]'); await pg.click('#wd-remove'); await pg.click('#wd-rmall');
      assert.equal(await text(pg, '#p-retry'), 'Practice this word again now');
      await pg.click('#undo-btn');
      assert.equal(await text(pg, '#p-retry'), 'Practice these 2 again now', 'Undo puts the summary back');
      assert.equal(await pg.$$eval('#p-rbody [data-word="rhythm"]', b => b.length), 1);
      // the button names the word it acts on
      await pg.click('#tab-lookup'); await pg.click('#l-edit'); await pg.click('[data-rm="rhythm"]');
      assert.equal(await text(pg, '#undo-more'), "Remove rhythm's answers too");
      await ctx.close();
      const b = await freshPage();
      await b.pg.click('#tab-lookup');
      await b.pg.evaluate(() => showHidden());
      await b.pg.waitForFunction(() => /isn't shown/.test(document.getElementById('l-say').textContent));
      await b.ctx.close();
    });
    await check('1.3.2 UX review round 2: a batch keeps naming what stays; voice replaces a typed search; nothing to clear can\'t be pressed', async () => {
      const now = Date.now(), d = 864e5;
      const { ctx, pg } = await freshPage({ 'sb.log': [{ t: now - 3 * d, w: 'rhythm', typed: 'rythm', ok: false, type: 'Missing letter', hints: 0 }, { t: now - 2 * d, w: 'liaison', typed: 'liason', ok: false, type: 'Vowel sounds', hints: 0 }],
        'sb.lookups': [{ t: now - 2 * d, w: 'rhythm', ok: false, mode: 'learn' }, { t: now - 6e6, w: 'liaison', ok: false, mode: 'learn' }, { t: now - 5e6, w: 'gorgeous', ok: true, mode: 'learn' }] });
      await pg.click('#tab-lookup'); await pg.click('#l-edit');
      await pg.click('[data-rm="liaison"]'); await pg.click('[data-rm="rhythm"]'); await pg.click('[data-rm="gorgeous"]');
      assert.equal(await text(pg, '#undo-msg'), '3 words removed. liaison and rhythm are still in your Wordbook.');
      assert.equal(await text(pg, '#undo-more'), 'Remove their answers too');
      assert.equal(await text(pg, '#undo-btn'), 'Undo all 3');
      await pg.click('#undo-more');
      assert.equal(await text(pg, '#undo-msg'), '3 words removed.', 'nothing left in the Wordbook to mention');
      assert.equal((await ls(pg, 'sb.log')).length, 0);
      await pg.click('#undo-btn');
      assert.deepEqual([(await ls(pg, 'sb.log')).length, (await ls(pg, 'sb.lookups')).length], [2, 3], 'Undo all puts everything back');
      await pg.click('#l-edit');
      await pg.fill('#l-guess', 'seperate'); await pg.press('#l-guess', 'Enter');
      await pg.evaluate(() => heardFinal('rhythm'));
      assert.deepEqual([await pg.inputValue('#l-guess'), await text(pg, '#l-sugg'), await text(pg, '#l-word')], ['', '', 'rhythm'], 'the spoken word replaces the typed search');
      await pg.waitForFunction(() => /^rhythm\. Tricky parts: rh\.$/.test(document.getElementById('l-say').textContent));
      assert.equal(await text(pg, '#l-inlbl'), 'Type rhythm yourself to unlock Copy', 'the word is named next to the box');
      await ctx.close();
      const c = await freshPage({ 'sb.lookups': [{ t: Date.now() - 2 * 864e5, w: 'rhythm', ok: false, mode: 'learn' }] });
      await c.pg.click('#gear'); await c.pg.click('#o-clear');
      assert.equal(await text(c.pg, '#c-count'), "That's 0 look-ups.");
      assert.equal(await c.pg.isDisabled('#c-go'), true, 'nothing in the last hour: Remove is off');
      await c.pg.check('input[name=c-range][value=all]');
      assert.equal(await c.pg.isDisabled('#c-go'), false);
      await c.ctx.close();
    });
    await check('1.3.2 review fixes: tricky parts in words, the reading font on the spelled word (#13, #14)', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('#tab-lookup');
      await pg.evaluate(() => showLookup(['necessary']));
      assert.equal(await text(pg, '#l-tricky'), 'Underlined, the parts people most often get wrong: ss and ary.');
      assert.equal(await pg.$$eval('#l-word .t', t => t.map(x => x.className).join('|')), 't|t tt', 'neighbouring parts are drawn apart');
      assert.equal(await pg.evaluate(() => document.getElementById('l-word').textContent), 'necessary', 'the word itself is unchanged');
      await ctx.close();
      const a = await freshPage({ 'sb.opts': { intro: 1, font: 'atkinson' } });
      await a.pg.click('#tab-lookup'); await a.pg.evaluate(() => showLookup(['necessary']));
      assert.match(await a.pg.$eval('#l-word', e => getComputedStyle(e).fontFamily), /^"?Atkinson Hyperlegible/);
      await a.ctx.close();
    });
    await check('1.3.2 review fixes: the ✕ says what stays, and Remove answers too joins the same Undo (#10)', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      await pg.click('#tab-lookup'); await pg.click('#l-edit');
      assert.match(await text(pg, '#l-recentnote'), /stays in your Wordbook/);
      await pg.click('[data-rm="rhythm"]');
      assert.equal(await text(pg, '#undo-msg'), "Removed rhythm's look-ups. Still in your Wordbook.");
      assert.equal(await pg.isVisible('#undo-more'), true);
      await pg.click('#undo-more');
      assert.equal(await text(pg, '#undo-msg'), 'Removed rhythm and its 2 practice answers.');
      assert.equal(await text(pg, '#undo-btn'), 'Undo', 'one Undo for both');
      assert.equal((await ls(pg, 'sb.log')).length, 0);
      await pg.click('#undo-btn');
      assert.deepEqual([(await ls(pg, 'sb.log')).length, (await ls(pg, 'sb.lookups')).length], [2, 3], 'Undo puts back the look-up and the answers');
      await pg.click('[data-rm="gorgeous"]');
      assert.equal(await text(pg, '#undo-msg'), 'Removed gorgeous', 'a word never practiced: nothing stays');
      assert.equal(await pg.isVisible('#undo-more'), false);
      await pg.click('[data-recent="zeitgeist"]');
      assert.equal(await pg.isVisible('#wordDlg'), true, 'in Edit, a word opens its page');
      assert.equal(await text(pg, '#wd-word'), 'zeitgeist');
      await ctx.close();
    });
    await check('1.3.2 review fixes: a finished round forgets removed words, so Practice these again can\'t bring them back (#11)', async () => {
      const { ctx, pg } = await freshPage();
      await pg.evaluate(() => startRound(['rhythm', 'separate'], 'list'));
      for (let i = 0; i < 2; i++) { // miss each word once, then type it back
        const w = await pg.evaluate(() => window.__spoken.at(-1).split('.')[0]);
        await pg.fill('#p-in', 'zz'); await pg.press('#p-in', 'Enter');
        await pg.click('#p-hide'); await pg.fill('#p-in', w); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      }
      if (await pg.isVisible('#p-end')) await pg.click('#p-end');
      await pg.waitForSelector('#p-done:not([hidden])');
      assert.match(await text(pg, '#p-retry'), /Practice (this word|these \d) again now/);
      const before = await pg.$$eval('#p-rbody [data-word]', b => b.map(x => x.dataset.word));
      assert.equal(before.length, 2, 'both missed');
      assert.equal(await text(pg, '#p-retry'), 'Practice these 2 again now');
      await pg.evaluate(w => removeHistory({ words: [w], scope: 'all' }), before[0]);
      assert.deepEqual(await pg.$$eval('#p-rbody [data-word]', b => b.map(x => x.dataset.word)), before.slice(1), 'gone from the review table');
      assert.equal(await text(pg, '#p-retry'), 'Practice this word again now');
      await pg.evaluate(w => removeHistory({ words: [w], scope: 'all' }), before[1]);
      assert.equal(await pg.isVisible('#p-retry'), false, 'nothing left to retry');
      await pg.click('#p-again').catch(() => {});
      await ctx.close();
    });
    await check('1.3.2 review fixes: the round size is remembered; Delete everything says what a later restore does', async () => {
      const { ctx, pg } = await freshPage();
      await pg.click('label:has([name=psize][value="20"])');
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.opts')).psize), 20);
      await pg.evaluate(() => { document.querySelector('[name=psize][value="10"]').checked = true; loadState(); });
      assert.equal(await pg.isChecked('[name=psize][value="20"]'), true, 'the size picked is kept');
      await pg.click('#gear'); await pg.click('#o-wipe');
      assert.match(await text(pg, '#o-wipetext'), /A backup restored later brings back everything in it, including words you removed before it was made\./);
      await ctx.close();
    });
    await check('apps: the web view\'s old copy stays when the native copy didn\'t save or is damaged', async () => {
      for (const mode of ['fails', 'damaged']) {
        const ctx = await browser.newContext({ serviceWorkers: 'block' });
        const pg = await ctx.newPage();
        await pg.addInitScript(m => {
          localStorage.setItem('sb.log', JSON.stringify([{ t: 1766000000000, w: 'necessary', typed: 'neccesary', ok: false, type: 'Double letters' }]));
          localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 }));
          const store = window.__store = m === 'damaged' ? { 'sb.migrated': '1', 'sb.log': '[{"t":1766', 'sb.opts': '{"intro":1}' } : {};
          window.LetterwisePlatform = { api: 1, name: 'ios', appVersion: '1.3.2',
            storage: { get: async k => store[k] ?? null, set: async (k, v) => { if (m === 'fails' && k === 'sb.log') throw new Error('disk full'); store[k] = v; }, remove: async k => { delete store[k]; } } };
        }, mode);
        await pg.goto(url);
        await pg.waitForTimeout(1500);
        assert.ok((await pg.evaluate(() => localStorage.getItem('sb.log')) || '').includes('neccesary'), `${mode}: the old copy of the history stays`);
        await ctx.close();
      }
    });
    await check('British users: British spelling under American words, a British voice first, Monday weeks and "14 Jan"', async () => {
      const ctx = await browser.newContext({ serviceWorkers: 'block', locale: 'en-GB' });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => { localStorage.setItem('sb.opts', JSON.stringify({ intro: 1 })); localStorage.setItem('sb.lookups', JSON.stringify([{ t: Date.now() - 864e5, w: 'color', ok: false, mode: 'quick' }])); window.__copied = []; navigator.clipboard.writeText = async t => { window.__copied.push(t); }; });
      await pg.goto(url); await pg.waitForFunction(() => !document.querySelector('main').inert);
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('quick'); heardFinal('color'); });
      assert.equal(await text(pg, '#l-homo'), 'In British spelling: colour. colour: C. O. L. O. U. R.Copy colour', 'the letters go with it for screen readers');
      await pg.waitForFunction(() => /In British spelling: colour\./.test(document.getElementById('l-say').textContent));
      await pg.click('#l-copyuk');
      await pg.waitForFunction(() => window.__copied.includes('colour'));
      await pg.evaluate(() => runAction({ type: 'lookup', word: 'tire' }));
      assert.match(await text(pg, '#l-homo'), /In British spelling: tyre \(for a wheel\)\./, 'a sense pair names its sense, without the word twice');
      await pg.evaluate(() => runAction({ type: 'lookup', word: 'license' }));
      assert.match(await text(pg, '#l-homo'), /In British spelling: licence \(the noun\)\./);
      assert.equal(await pg.evaluate(() => variantNote({ kind: 'sense', note: 'licence is the British noun' }, 'licence', 'license')), 'Licence is the British and Canadian noun. Letterwise uses: license.');
      assert.equal(await pg.evaluate(() => variantNote({ kind: 'sense', note: 'cheque for paying from a bank' }, 'cheque', 'check')), 'Cheque is the British and Canadian spelling, for paying from a bank. Letterwise uses: check.');
      await pg.evaluate(() => runAction({ type: 'lookup', word: 'dialog' }));
      assert.match(await text(pg, '#l-homo'), /^Also spelled dialogue\./);
      await pg.evaluate(() => runAction({ type: 'lookup', word: 'rhythm' }));
      assert.equal(await pg.$('#l-copyuk'), null, 'no British line for words spelled the same');
      const r = await pg.evaluate(() => {
        const v = (lang, name, local = true) => ({ voiceURI: name, name, lang, localService: local });
        return [homeRegion(), fmtDay(new Date(2027, 0, 14).getTime()), weekDay(new Date(2027, 0, 18)),
          pickVoiceFrom([v('en-US', 'Samantha'), v('en-US', 'Zoe (Premium)'), v('en-GB', 'Daniel')], '').name];
      });
      assert.deepEqual(r, ['GB', '14 Jan', 0, 'Daniel'], 'region, date order, Monday starts the week, the British voice');
      await ctx.close();
      const us = await freshPage();
      assert.deepEqual(await us.pg.evaluate(() => [homeRegion(), fmtDay(new Date(2027, 0, 14).getTime()), weekDay(new Date(2027, 0, 17))]), ['', 'Jan 14', 0], 'a US browser: Jan 14, Sunday weeks');
      await us.ctx.close();
    });
    await check('removals: the word key and hash are fixed', async () => {
      const { ctx, pg } = await freshPage();
      assert.deepEqual(await pg.evaluate(() => [fnv64(''), fnv64('a'), removalKey('  Don\u2019t   Go '), validRecord({ id: 'abcdefgh', h: null, from: 0, to: 5, scope: 'all', at: 4 })]), ['cbf29ce484222325', 'af63dc4c8601ec8c', "don't go", false]);
      await ctx.close();
    });
    await check('removals: a word, a scope, a time range; Undo puts it back exactly; the next action commits', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      await pg.evaluate(() => removeHistory({ words: ['zeitgeist'] }));
      assert.deepEqual((await ls(pg, 'sb.lookups')).map(l => l.w), ['rhythm', 'gorgeous'], 'look-ups only: gone from look-ups');
      assert.equal(await pg.evaluate(() => pool().includes('zeitgeist')), false, 'and from practice');
      assert.equal((await ls(pg, 'sb.log')).length, 2, 'answers untouched');
      const gated = await pg.evaluate(() => JSON.parse(backupJSON()));
      assert.ok(gated.lookups.some(l => l.w === 'zeitgeist') && !gated.removed, 'while Undo is pending, backups keep the rows and leave out the record');
      await pg.evaluate(() => undoRemoval());
      assert.deepEqual((await ls(pg, 'sb.lookups')).map(l => l.w), ['rhythm', 'zeitgeist', 'gorgeous'], 'Undo puts it back');
      assert.equal((await ls(pg, 'sb.removed')).length, 0, 'and its record goes');
      await pg.evaluate(() => removeHistory({ words: ['rhythm'], scope: 'all' }));
      assert.equal((await ls(pg, 'sb.log')).length, 0, 'with practice answers: answers gone too');
      await pg.evaluate(() => showUndo('Removed rhythm'));
      await pg.click('#tab-progress'); // another action commits
      assert.equal(await pg.isVisible('#undobar'), false);
      const [saved, hRhythm] = await pg.evaluate(() => [JSON.parse(backupJSON()), fnv64('rhythm')]);
      assert.ok(saved.removed.length === 1 && saved.removed[0].h === hRhythm && !JSON.stringify(saved.removed).includes('rhythm'), 'committed: the record is in backups, without the word');
      await pg.evaluate(() => removeHistory({ from: Date.now() - 36e5 }));
      assert.deepEqual((await ls(pg, 'sb.lookups')).map(l => l.w), ['zeitgeist'], 'the last hour only');
      await ctx.close();
    });
    await check('removals: backups and other devices can\'t bring words back; their records purge here; bad or fast-clock records are tamed', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      const now = Date.now();
      await pg.evaluate(() => { removeHistory({ words: ['zeitgeist'] }); commitUndo(); });
      await pg.evaluate(t => mergeBackup({ app: 'letterwise', version: 1, log: [], lookups: [{ t, w: 'zeitgeist', ok: false, mode: 'learn' }] }), now - 2 * 36e5);
      assert.equal((await ls(pg, 'sb.lookups')).some(l => l.w === 'zeitgeist'), false, 'a backup can\'t add it back');
      const res = await pg.evaluate(t => { const r = mergeBackup({ app: 'letterwise', version: 1, log: [], lookups: [{ t, w: 'zeitgeist', ok: false, mode: 'learn' }] }); return [r.skipped, r.purged]; }, now - 2 * 36e5);
      assert.deepEqual(res, [1, 0], 'and says so: one row stayed out');
      await pg.evaluate(n => mergeBackup({ app: 'letterwise', version: 1, log: [], lookups: [], removed: [{ id: 'otherdevice1', h: fnv64('gorgeous'), from: 0, to: n + 2 * 36e5, scope: 'lookups', at: n + 2 * 36e5 }, { id: 'badrecord01', h: null, from: 0, to: n + 9e9, scope: 'all', at: n }] }), now);
      assert.equal((await ls(pg, 'sb.lookups')).some(l => l.w === 'gorgeous'), false, 'another device\'s record removes it here');
      assert.equal((await ls(pg, 'sb.log')).length, 2, 'a bad record (to after at) is dropped');
      const rec = (await ls(pg, 'sb.removed')).find(r => r.id === 'otherdevice1');
      assert.ok(rec.to <= Date.now() && rec.at <= Date.now(), 'a fast clock\'s record is clamped to now');
      await pg.evaluate(() => runAction({ type: 'shared', word: 'gorgeous', t: Date.now() }));
      assert.ok((await ls(pg, 'sb.lookups')).some(l => l.w === 'gorgeous'), 'a new look-up after the removal is kept');
      await ctx.close();
    });
    await check('removals: Edit removes a word with focus on the next; the word dialog and Clear; badges stay; Delete everything clears records', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      const firstBadge = await pg.evaluate(() => !!badges().first);
      await pg.click('#tab-lookup'); await pg.click('#l-edit');
      assert.equal(await pg.getAttribute('#l-edit', 'aria-pressed'), 'true');
      await pg.click('[data-rm="gorgeous"]');
      assert.equal(await text(pg, '#undo-msg'), 'Removed gorgeous');
      assert.equal(await pg.evaluate(() => document.activeElement.dataset.rm), 'zeitgeist', 'focus moves to the next remove button');
      await pg.click('#l-edit');
      await pg.evaluate(() => openWord('rhythm')); await pg.click('#wd-remove');
      assert.match(await text(pg, '#wd-removetext'), /1 look-up, 2 answers/);
      await pg.click('#wd-rmall');
      assert.equal(await pg.$eval('#wordDlg', d => d.open), false);
      await pg.waitForTimeout(80); // the dialog's close event comes a moment later and must not commit
      assert.ok(await pg.isVisible('#undobar'), 'Undo survives the dialog closing');
      assert.equal(await text(pg, '#undo-btn'), 'Undo', 'opening another removal committed the earlier one');
      assert.equal(await pg.evaluate(() => !!badges().first), firstBadge, 'a badge already earned stays');
      await pg.click('#gear'); await pg.click('#o-clear');
      await pg.check('input[name=c-range][value=all]');
      assert.match(await text(pg, '#c-count'), /1 look-up/);
      await pg.click('#c-go');
      await pg.waitForTimeout(80);
      assert.deepEqual([await pg.$eval('#settings', d => d.open), await pg.evaluate(() => document.activeElement.id), await pg.isVisible('#undobar')], [false, 'undo-btn', true], 'Clear closes Settings and lands on Undo, which stays');
      assert.equal((await ls(pg, 'sb.lookups')).length, 0);
      await pg.click('#gear'); await pg.click('#o-clear');
      assert.deepEqual(await pg.evaluate(() => [document.querySelector('input[name=c-range]:checked').value, document.getElementById('c-practice').checked]), ['3600000', false], 'Clear opens on the last hour, without answers');
      await pg.click('#c-cancel'); await pg.click('#o-done');
      await pg.click('#gear'); await pg.click('#o-wipe'); await pg.click('#o-wipeyes');
      await pg.waitForFunction(() => !localStorage.getItem('sb.removed'));
      await ctx.close();
    });
    await check('removals: two in a row join one Undo; a refused one shows no Undo button', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      await pg.click('#tab-lookup'); await pg.click('#l-edit');
      await pg.click('[data-rm="gorgeous"]'); await pg.click('[data-rm="zeitgeist"]');
      assert.equal(await text(pg, '#undo-btn'), 'Undo all 2');
      await pg.click('#undo-msg'); // a tap on the bar's text doesn't commit
      assert.ok(await pg.isVisible('#undo-btn'));
      await pg.waitForTimeout(80);
      assert.equal(await text(pg, '#undo-say'), '2 words removed.', 'said to a screen reader');
      await pg.click('#undo-btn');
      assert.equal((await ls(pg, 'sb.lookups')).length, 3, 'both back');
      assert.deepEqual([await text(pg, '#undo-say'), await pg.evaluate(() => document.activeElement.id)], ['Put back.', 'l-recenthead'], 'Undo is announced; focus on the heading');
      await ctx.close();
      const full = rmSeed(); full['sb.removed'] = Array.from({ length: 5000 }, (_, i) => ({ id: 'filler' + String(i).padStart(6, '0'), h: (i + 1).toString(16).padStart(16, '0'), from: 0, to: 1, scope: 'lookups', at: 1 }));
      const b = await freshPage(full);
      await b.pg.click('#tab-lookup'); await b.pg.click('#l-edit');
      await b.pg.click('[data-rm="gorgeous"]');
      assert.match(await text(b.pg, '#undo-msg'), /Too many removals/);
      await b.pg.click('#tab-progress');
      assert.equal(await b.pg.isVisible('#undobar'), false, 'the refusal goes on the next action');
      await b.pg.click('#tab-lookup');
      assert.equal(await b.pg.isVisible('#undo-btn'), false, 'past the cap: no Undo button');
      assert.equal((await ls(b.pg, 'sb.lookups')).length, 3, 'and nothing removed');
      await b.ctx.close();
    });
    await check('removals: a running round drops a word removed with its answers, without speaking off the Practice tab', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      await pg.evaluate(() => startRound(['rhythm', 'gorgeous', 'zeitgeist']));
      const first = (await pg.evaluate(() => roundLeft()))[0];
      await pg.click('#tab-wordbook');
      await pg.evaluate(() => { window.__said = []; const s = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { __said.push(u.text); }; });
      await pg.evaluate(w => removeHistory({ words: [w], scope: 'all' }), first);
      const [words, said] = await pg.evaluate(() => [roundLeft(), __said]);
      assert.equal(words.includes(first), false, 'the removed word is gone from the round');
      assert.deepEqual(said, [], 'and the next word isn\'t spoken over the Wordbook');
      await ctx.close();
    });
    await check('removals: Sprint\'s unlock is kept with the badges and travels in a backup', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      assert.equal(await pg.evaluate(() => !!sprintEarned()), false);
      await pg.evaluate(t => mergeBackup({ app: 'letterwise', version: 1, log: [], lookups: [], badges: { sprinter: { t }, nonsense: { t } } }), Date.now() - 864e5);
      assert.equal(await pg.evaluate(() => !!sprintEarned()), true, 'a backup carries Sprint unlocked');
      assert.equal(await pg.evaluate(() => 'nonsense' in JSON.parse(localStorage.getItem('sb.badges'))), false, 'unknown badges are ignored');
      await ctx.close();
    });
    await check('removals: a reminder answer from before a removal stays removed', async () => {
      const { ctx, pg } = await freshPage(rmSeed());
      await pg.evaluate(() => { removeHistory({ words: ['rhythm'], scope: 'all' }); commitUndo(); });
      await pg.evaluate(() => runAction({ type: 'answered', word: 'rhythm', typed: 'rhythm', t: Date.now() - 6e4 }));
      assert.equal((await ls(pg, 'sb.log')).length, 0, 'answered before the removal: not added');
      await pg.evaluate(() => runAction({ type: 'answered', word: 'rhythm', typed: 'rhythm', t: Date.now() }));
      assert.equal((await ls(pg, 'sb.log')).length, 1, 'answered after it: a new answer');
      await ctx.close();
    });

    // ---------- spelling modes (slice 18) ----------
    const modePage = async ({ locale = 'en-US', languages = null, store = {}, opts = null } = {}) => {
      const ctx = await browser.newContext({ serviceWorkers: 'block', locale });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`modes: ${e.message}`));
      await pg.addInitScript(([d, o, langs]) => {
        if (o) localStorage.setItem('sb.opts', JSON.stringify(o));
        for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v));
        if (langs) Object.defineProperty(navigator, 'languages', { get: () => langs });
        window.__spoken = []; window.__copied = [];
        if (window.speechSynthesis) window.speechSynthesis.speak = u => window.__spoken.push(u.text);
        if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied.push(t); return Promise.resolve(); };
      }, [store, opts, languages]);
      await pg.goto(url);
      await pg.waitForFunction(() => !document.querySelector('main').inert);
      return { ctx, pg };
    };
    const gbOpts = (v = 'gb') => ({ intro: 1, grouped: 1, spelling: { v, chosen: true } });
    await check('spelling modes: the default comes from the first English language, once; upgraders keep American with a card', async () => {
      for (const [locale, langs, want] of [['en-GB', null, 'gb'], ['en-IE', null, 'gb'], ['en-AU', null, 'gb'], ['en-IN', null, 'gb'], ['en-CA', null, 'ca'], ['en-US', null, 'us'], ['fr-FR', ['fr-FR', 'en-GB'], 'gb'], ['fr-FR', ['fr-FR'], 'us'], ['fr-CA', ['fr-CA'], 'ca'], ['en-150', ['en-150'], 'gb']]) {
        const { ctx, pg } = await modePage({ locale, languages: langs });
        const s = await pg.evaluate(() => spellProbe().spelling);
        assert.equal(s.v, want, `${locale} ${langs || ''}`);
        assert.equal(s.chosen, false, 'a default, not a choice');
        if (want !== 'us') assert.match(await text(pg, '#in-spell'), new RegExp(`^Spelling: ${want === 'ca' ? 'Canadian' : 'British'}(, as used in (Ireland|Australia|India))? \\(from your browser's language\\)\\. Change it in Settings\\.$`), 'the intro says it once');
        else assert.equal(await pg.$eval('#in-spell', e => e.hidden), true);
        await ctx.close();
      }
      assert.deepEqual(await (async () => { const { ctx, pg } = await modePage(); const r = await pg.evaluate(() => ['GB', 'DE', 'CA', 'PH', '150', '001', ''].map(regionMode)); await ctx.close(); return r; })(), ['gb', 'us', 'ca', 'us', 'gb', 'us', 'us']);
      // An upgrader on a British phone: American, and a one-time card on Practice and Look up.
      const { ctx, pg } = await modePage({ locale: 'en-GB', opts: { intro: 1 }, store: { 'sb.lookups': [{ t: Date.now() - 864e5, w: 'rhythm', ok: false, mode: 'quick' }] } });
      assert.deepEqual(await pg.evaluate(() => spellProbe().spelling), { v: 'us', chosen: false, card: 'gb' });
      assert.equal(await pg.$eval('#p-spellcard', e => e.hidden), false);
      assert.match(await text(pg, '#p-spellq'), /^Letterwise can now teach British spelling \(colour, centre, organise\)\. Your words and rings stay as they are\. Switch\?$/);
      await pg.click('#p-spellcard [data-spell=switch]');
      assert.deepEqual(await pg.evaluate(() => spellProbe().spelling), { v: 'gb', chosen: true });
      assert.match(await text(pg, '#p-spellq'), /^Now teaching British spelling\. Your words, rings and streaks are as they were\.$/, 'a confirmation where the card was');
      assert.equal(await pg.$eval('#p-spellcard', e => e.getAttribute('role')), 'status');
      assert.equal(await pg.$eval('#l-spellcard', e => e.hidden), true);
      // Settings shows it; Delete everything starts again as a new install (British, no card).
      await pg.evaluate(() => { document.getElementById('o-wipeyes').click(); });
      await pg.waitForFunction(() => spellProbe().spelling && spellProbe().spelling.chosen === false);
      assert.deepEqual(await pg.evaluate(() => [spellProbe().spelling.v, !!spellProbe().spelling.card, spellProbe().intro]), ['gb', false, 1]);
      await ctx.close();
      // A 1.3.x user who closed the intro with no history is an upgrader too.
      const b = await modePage({ locale: 'en-GB', opts: { intro: 1 } });
      assert.deepEqual(await b.pg.evaluate(() => spellProbe().spelling), { v: 'us', chosen: false, card: 'gb' });
      await b.ctx.close();
    });
    await check('spelling modes: keyOf, spelled and groupOf follow the data (senses and oneWay never map)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      const r = await pg.evaluate(() => ({
        keys: ['colour', 'Colour blind', 'tyre', 'storey', 'analyses', 'practised', 'judgement', 'grey', 'rhythm'].map(keyOf),
        gb: ['color', 'judgment', 'canceled', 'tire', 'practiced', 'analyzes', 'analyses', 'realize', 'license', 'center'].map(w => spelled(w, 'gb')),
        ca: ['color', 'organize', 'behavior', 'analyzes', 'dialog', 'judgment', 'check', 'practiced'].map(w => spelled(w, 'ca')),
        group: [groupOf('practiced'), groupOf('color'), groupOf('tire')],
        known: [knownForm('colour'), knownForm('seperate'), knownForm('organise')],
        oxford: [isOxford('realize', 'realise'), isOxford('analyze', 'analyse'), isOxford('tranquilizer', 'tranquilliser')]
      }));
      assert.deepEqual(r.keys, ['color', 'Color blind', 'tyre', 'storey', 'analyses', 'practiced', 'judgment', 'gray', 'rhythm']);
      assert.deepEqual(r.gb, ['colour', 'judgement', 'cancelled', 'tire', 'practised', 'analyses', 'analyses', 'realise', 'license', 'centre']);
      assert.deepEqual(r.ca, ['colour', 'organize', 'behaviour', 'analyzes', 'dialogue', 'judgment', 'check', 'practised']);
      assert.deepEqual(r.group, [['practiced', 'practised'], ['color', 'colour'], ['tire']]);
      assert.deepEqual(await pg.evaluate(() => [groupOf(keyOf('colour-blind')), keyOf("colour's"), spelled("colour's", 'gb'), groupOf('color blind')]), [['color-blind', 'colour-blind'], "colour's", "colour's", ['color blind', 'colour blind']], 'the same word runs everywhere');
      assert.deepEqual(r.known, [true, false, true]);
      assert.deepEqual(r.oxford, [true, false, false]);
      await ctx.close();
    });
    await check('spelling modes: answers in British and Canadian modes, with the right notes', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      const r = await pg.evaluate(() => {
        const k = (t, w, m) => { const j = judge(t, w, m); return j === null ? 'exact' : j === false ? 'wrong' : `${j.kind}: ${j.note}`; };
        return [k('colour', 'color', 'gb'), k('color', 'color', 'gb'), k('realize', 'realize', 'gb'), k('analyze', 'analyze', 'gb'), k('judgment', 'judgment', 'gb'),
          k('canceled', 'canceled', 'gb'), k('tyre', 'tire', 'gb'), k('analyzes', 'analyses', 'gb'), k('analyzes', 'analyzes', 'gb'), k('colr', 'color', 'gb'),
          k('organise', 'organize', 'ca'), k('center', 'center', 'ca'), k('tyre', 'tire', 'ca'), k('cheque', 'check', 'ca'), k('colour', 'color', 'us')];
      });
      assert.deepEqual(r, ['exact', "american: color is the American spelling. You're learning British spelling: colour.", "oxford: Also accepted: some British writers use -ize too. You're learning: realise.",
        "american: analyze is the American spelling. You're learning British spelling: analyse.", "both: Also accepted. You're learning: judgement.",
        "american: canceled is the American spelling. You're learning British spelling: cancelled.", 'sense: Both are British spellings, for different meanings: tyre (on a wheel), tire (to become weary).',
        'wrong', "american: analyzes is the American spelling. You're learning British spelling: analyses.", 'wrong',
        'british: organise is the British spelling. Canadian spelling uses organize.', 'american: center is the American spelling. Canadian spelling uses centre.',
        'british: tyre is the British spelling, for a wheel. Canadian spelling uses tire.', 'sense: Both are Canadian spellings, for different meanings: cheque (for paying from a bank), check (to look over, or a tick).',
        'british: colour is the British and Canadian spelling. Letterwise uses American spelling: color.']);
      await ctx.close();
    });
    await check('spelling modes: a British round teaches colour, keeps the American word in history, and lists American answers', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.evaluate(() => startRound(['color', 'realize'], 'list'));
      for (let i = 0; i < 2; i++) {
        await pg.waitForFunction(() => spellProbe().phase === 'ask');
        const w = await pg.evaluate(() => spellProbe().cur);
        await pg.fill('#p-in', w === 'color' ? 'colour' : 'realize'); await pg.click('#p-check');
        if (w === 'color') { assert.equal(await text(pg, '#p-fb .verdict'), 'Correct'); assert.equal(await pg.$$eval('#p-fb .tile', ts => ts.length), 6, 'six tiles for colour'); assert.equal(await pg.$('#p-fb .msg'), null, 'no note for the taught form'); await pg.waitForFunction(() => spellProbe().phase !== 'right', null, { timeout: 4000 }); }
        else { assert.match(await text(pg, '#p-fb'), /Also accepted: some British writers use -ize too\. You're learning: realise\./); await pg.evaluate(() => next()); }
      }
      await pg.waitForFunction(() => spellProbe().phase === 'done');
      const rows = await ls(pg, 'sb.log');
      assert.deepEqual(rows.map(r => [r.w, r.typed, r.ok]).sort(), [['color', 'colour', true], ['realize', 'realize', true]], 'stored under the American word');
      assert.doesNotMatch(await text(pg, '#p-rightchips'), /spellings accepted/, 'Oxford answers aren\'t listed');
      // An American answer is listed in British mode.
      await pg.evaluate(() => startRound(['color'], 'list'));
      await pg.fill('#p-in', 'color'); await pg.click('#p-check');
      assert.match(await text(pg, '#p-fb'), /color is the American spelling\. You're learning British spelling: colour\./);
      await pg.evaluate(() => next());
      await pg.waitForFunction(() => spellProbe().phase === 'done');
      assert.match(await text(pg, '#p-rightchips'), /American spellings accepted: color \(colour\)\./);
      await ctx.close();
    });
    await check('spelling modes: Look up in British mode opens variant forms and senses forms, keeps typos, and stores the key', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('quick'); findSpelling('colour'); });
      assert.equal(await text(pg, '#l-word'), 'colour');
      assert.equal(await text(pg, '#l-homo'), 'In American spelling: color. color: C. O. L. O. R.Copy color');
      assert.equal(await text(pg, '#l-copy'), 'Copy colour');
      await pg.click('#l-copy'); await pg.waitForFunction(() => window.__copied.includes('colour'));
      await pg.evaluate(() => findSpelling('realize'));
      assert.equal(await text(pg, '#l-word'), 'realise');
      assert.match(await text(pg, '#l-homo'), /^Also spelled realize \(American, and some British writers\)\./);
      await pg.evaluate(() => findSpelling('tyre'));
      assert.equal(await text(pg, '#l-word'), 'tyre', 'a senses form is a word of its own');
      assert.match(await text(pg, '#l-homo'), /Both are British spellings, for different meanings: tyre \(on a wheel\), tire \(to become weary\)\./);
      // Typed back, then the setting changes with the card open: one row, Copy stays unlocked.
      await pg.evaluate(() => { setLookMode('learn'); findSpelling('neighbour'); });
      await pg.fill('#l-in', 'neighbour'); await pg.click('#l-check');
      await pg.evaluate(() => { setSpelling('us'); setSpelling('gb'); });
      assert.equal(await pg.evaluate(() => spellProbe().lookups.filter(w => w === 'neighbor').length), 1, 'logged once');
      assert.equal(await pg.$eval('#l-copy', b => b.disabled), false);
      await pg.evaluate(() => { setLookMode('quick'); findSpelling('seperate'); });
      assert.match(await text(pg, '#l-sugg'), /Did you mean:/);
      assert.equal(await pg.$eval('#l-result', e => e.hidden), true);
      await pg.evaluate(() => settleLookup());
      assert.deepEqual((await ls(pg, 'sb.lookups')).map(l => l.w), ['color', 'realize', 'tyre', 'neighbor'], 'look-ups stored under the key (tyre is its own word)');
      await pg.click('#l-spell').catch(() => {});
      await pg.evaluate(() => { findSpelling('colour'); document.getElementById('l-spell').click(); });
      await pg.waitForFunction(() => window.__spoken.some(t => /U/.test(t) && /C/.test(t)));
      assert.ok((await pg.evaluate(() => window.__spoken.at(-1))).split(/[ ,.]+/).filter(Boolean).length >= 6, 'Spell it out says six letters');
      await ctx.close();
    });
    await check('spelling modes: one word in two spellings is one word: practice, chips, counts and removals', async () => {
      const now = Date.now(), d = 864e5;
      const { ctx, pg } = await modePage({ opts: gbOpts(), store: {
        'sb.lookups': [{ t: now - 3 * d, w: 'judgement', ok: false, mode: 'quick' }, { t: now - 2 * d, w: 'judgment', ok: false, mode: 'quick' }, { t: now - d, w: 'grey', ok: false, mode: 'siri' }],
        'sb.log': [{ t: now - 2 * d, w: 'judgment', typed: 'judgemant', ok: false, type: '', hints: 0 }] } });
      const r = await pg.evaluate(() => ({ pool: pool().filter(w => /judg|gr[ae]y/i.test(w)), quiz: reminderQuiz().filter(q => /judg/.test(q.answer)).map(q => [q.answer, q.key, (q.alt || []).join('|')]),
        round: plannedRound(20).words.filter(w => /judg/i.test(w)) }));
      assert.deepEqual(r.pool.sort(), ['gray', 'judgment']);
      assert.deepEqual(r.round, ['judgment'], 'asked once, never judgement as a new look-up');
      assert.deepEqual(r.quiz, [['judgement', 'judgment', 'judgment']], 'the reminder asks the British form and carries the key');
      await pg.click('#tab-lookup');
      assert.equal(await pg.$$eval('#l-recent [data-recent]', bs => bs.map(b => b.textContent).join(',')), 'grey,judgement', 'one chip per word, in British spelling');
      await pg.evaluate(() => { setLookMode('quick'); runAction({ type: 'lookup', word: 'judgment' }); });
      assert.match(await text(pg, '#l-tricky'), /looked this up 2 times before/);
      // Removing it removes every spelling, even one arriving later from a backup; Undo brings both back.
      await pg.evaluate(() => { settleLookup(); removeHistory({ words: ['judgment'] }); });
      assert.deepEqual((await pg.evaluate(() => spellProbe().lookups)).filter(w => /judg/.test(w)), []);
      await pg.evaluate(() => mergeBackup({ app: 'letterwise', version: 1, log: [], lookups: [{ t: Date.now() - 4 * 864e5, w: 'judgement', ok: false, mode: 'quick' }] }));
      assert.deepEqual((await pg.evaluate(() => spellProbe().lookups)).filter(w => /judg/.test(w)), [], 'a judgement row from a backup stays removed');
      await pg.evaluate(() => undoRemoval());
      assert.deepEqual((await pg.evaluate(() => spellProbe().lookups)).filter(w => /judg/.test(w)).sort(), ['judgement', 'judgment', 'judgment'], 'Undo brings every spelling back (the seed rows and the look-up just made)');
      await ctx.close();
    });
    await check('spelling modes: grouping starts with a badge snapshot; shared senses forms; reminders record under the key', async () => {
      const now = Date.now(), d = 864e5;
      const words = ['rhythm', 'necessary', 'separate', 'definitely', 'calendar', 'tomorrow', 'weird', 'receive', 'grey', 'gray'];
      const mastered = words.flatMap((w, i) => [0, 1, 2].map(k => ({ t: now - (30 - i) * d + k * 2 * d, w, typed: w, ok: true, type: '', hints: 0 })));
      const { ctx, pg } = await modePage({ opts: { intro: 1, spelling: { v: 'gb', chosen: true } }, store: { 'sb.log': mastered } });
      assert.deepEqual(await pg.evaluate(() => [spellProbe().grouped, Object.keys(spellProbe().badges || {}).includes('ten')]), [1, true], 'ten mastered before grouping (grey and gray were two): the badge is kept');
      assert.ok(await pg.evaluate(() => !!badges().ten), 'and still shown, though grouping counts nine');
      await pg.evaluate(() => runAction({ type: 'shared', word: 'cheque' }));
      assert.ok((await pg.evaluate(() => spellProbe().lookups)).includes('cheque'), 'cheque is its own word in British mode');
      await pg.evaluate(() => runAction({ type: 'answered', word: 'colour', key: 'color', typed: 'colour' }));
      await pg.evaluate(() => runAction({ type: 'answered', word: 'colour', key: 'rhythm', typed: 'color' }));
      const rows = (await ls(pg, 'sb.log')).slice(-2).map(r => [r.w, r.typed, r.ok]);
      assert.deepEqual(rows, [['color', 'colour', true], ['color', 'color', true]], 'the key, or the answer\'s key when the key doesn\'t belong');
      const us = await modePage({ opts: { intro: 1, grouped: 1 } });
      await us.pg.evaluate(() => runAction({ type: 'shared', word: 'cheque' }));
      assert.deepEqual(await us.pg.evaluate(() => spellProbe().lookups), ['check'], 'American mode adds check, as before');
      await us.ctx.close();
      await ctx.close();
    });
    await check('spelling modes: the family filter, Anki, recognition and a mid-round switch', async () => {
      const { ctx, pg } = await modePage({ locale: 'en-GB', opts: gbOpts(), store: { 'sb.lookups': [{ t: Date.now() - 864e5, w: 'shit', ok: false, mode: 'quick' }, { t: Date.now() - 864e5, w: 'color', ok: false, mode: 'quick' }] } });
      assert.equal(await pg.evaluate(() => pool().includes('shit')), false, 'the family filter still hides a mature look-up');
      const anki = await pg.evaluate(() => { document.getElementById('a-which') && (document.getElementById('a-which').value = 'lookups'); return ankiFile().text; });
      assert.match(anki, /\[anki:tts lang=en_GB\]/); assert.doesNotMatch(anki, /en_US/);
      assert.deepEqual(await pg.evaluate(() => { const a = recLang(); setSpelling('us'); const b = recLang(); setSpelling('ca'); return [a, b, recLang()]; }), ['en-GB', 'en-US', 'en-CA'], 'a region whose own spelling differs falls back to en-CA');
      await pg.evaluate(() => { setSpelling('ca'); showTab('lookup'); findSpelling('organise'); });
      await pg.waitForFunction(() => /organise is the British spelling\. Canadian spelling uses organize\..*organize/.test(document.getElementById('l-say').textContent));
      await pg.evaluate(() => { setSpelling('gb'); showTab('practice'); startRound(['behavior', 'color'], 'list'); setSpelling('us'); });
      assert.equal(await pg.evaluate(() => spellProbe().sp), 'gb', 'the word on screen keeps its spelling (the change starts at the next word; checked in the code review fixes)');
      await pg.evaluate(() => { setSpelling('gb'); startRound(['behavior', 'color'], 'list'); });
      assert.match(await pg.evaluate(() => judge('color', 'color').note), /^color is the American spelling\. You're learning British spelling: colour\.$/, 'a normal round never says "This list"');
      await pg.evaluate(() => { setSpelling('us'); startRound(['color'], 'list', { sp: 'gb' }); setSpelling('gb'); setSpelling('us'); });
      assert.deepEqual(await pg.evaluate(() => [spellProbe().sp, judge('color', 'color').note]), ['gb', 'color is the American spelling. This list uses British spelling: colour.'], 'a shared list keeps its own spelling');
      await pg.evaluate(() => { setSpelling('gb'); startRound(['behavior'], 'list'); });
      await pg.click('#p-hintbtn'); await pg.click('#p-hintbtn');
      assert.match(await pg.$eval('#p-hintview .blanks', e => e.getAttribute('aria-label')), /^9 letters/, 'hints count behaviour\'s letters');
      // Changing the setting with a card open shows the card in the new spelling.
      await pg.evaluate(() => { setSpelling('us'); showTab('lookup'); setLookMode('quick'); runAction({ type: 'lookup', word: 'color' }); setSpelling('gb'); });
      assert.equal(await text(pg, '#l-word'), 'colour');
      await ctx.close();
    });

    await check('spelling modes: British forms split with the British patterns, which carry their license and are cached offline', async () => {
      const gbFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'hyphen-gb.json'), 'utf8'));
      assert.ok(gbFile.patterns.length > 10000 && /must contain conditions identical to these/.test(gbFile.license), 'the ukhyphen conditions travel with the patterns');
      assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\.\/hyphen-gb\.json'/);
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.evaluate(() => wordParts('colour'));
      await pg.waitForFunction(() => wordParts('colour').length > 1);
      const r = await pg.evaluate(() => ['colour', 'jewellery', 'realise', 'recognise', 'paralyse', 'color', 'realize'].map(w => wordParts(w).join('·')));
      assert.deepEqual(r.slice(0, 5), ['col·our', 'jew·ellery', 'real·ise', 're·cog·nise', 'para·lyse'], 'the British patterns (they split jewellery the same way the US ones do)');
      assert.equal(r[5], 'col·or', 'American forms keep the US patterns');
      await ctx.close();
    });
    await check('spelling modes: UX round 1 fixes (the verb practise, meaning cues, Canadian tyre, Word of the day, letters for screen readers)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      assert.match(await text(pg, 'label:has(#o-remind)'), /Remind me to practise every day/);
      await pg.evaluate(() => setSpelling('us'));
      assert.match(await text(pg, 'label:has(#o-remind)'), /Remind me to practice every day/, 'back to American');
      await pg.evaluate(() => setSpelling('gb'));
      assert.deepEqual(await pg.evaluate(() => [senseCue('license', 'gb'), senseCue('practice', 'gb'), senseCue('color', 'gb'), senseCue('license', 'us')]), ['The meaning asked: the verb.', 'The meaning asked: the noun.', '', '']);
      await pg.evaluate(() => { setSpelling('ca'); showTab('lookup'); setLookMode('quick'); findSpelling('tyre'); });
      assert.equal(await pg.$$eval('#l-sugg [data-sugg]', bs => bs.some(b => b.textContent === 'tyre')), false, 'the typed form is never offered back');
      await pg.evaluate(() => showLookup(['tyre']));
      assert.match(await text(pg, '#l-homo'), /^tyre is the British spelling, for a wheel\. Canadian spelling uses tire\./);
      await pg.evaluate(() => { setSpelling('gb'); showTab('practice'); startRound(['color'], 'list'); });
      await pg.fill('#p-in', 'color'); await pg.click('#p-check');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Right, in American spelling');
      assert.match(await pg.$eval('#p-fb .vh', e => e.textContent), /colour: C/, 'the letters for screen readers');
      await ctx.close();
    });
    await check('spelling modes: UX round 2 fixes (taught words untouched, another meaning, the card during a round, the hint, Canadian kerb)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('quick'); findSpelling('practicing'); });
      assert.equal(await text(pg, '#l-word'), 'practising');
      assert.match(await text(pg, '#l-homo'), /In American spelling: practicing\./, 'the American word is never rewritten');
      await pg.evaluate(() => { showTab('practice'); startRound(['license'], 'list'); });
      assert.match(await text(pg, '#p-ctx'), /The meaning asked: the verb\./);
      await pg.fill('#p-in', 'licence'); await pg.click('#p-check');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Right word, other meaning');
      await pg.evaluate(() => next());
      await pg.waitForFunction(() => spellProbe().phase === 'done');
      assert.equal((await ls(pg, 'sb.log')).at(-1).hints, 2, 'counted as helped: no ring this time');
      await ctx.close();
      // An upgrader's card hides while a round runs.
      const u = await modePage({ locale: 'en-GB', opts: { intro: 1 }, store: { 'sb.lookups': [{ t: Date.now() - 864e5, w: 'rhythm', ok: false, mode: 'quick' }] } });
      assert.equal(await u.pg.$eval('#p-spellcard', e => e.hidden), false);
      await u.pg.evaluate(() => startRound(['rhythm'], 'list'));
      assert.equal(await u.pg.$eval('#p-spellcard', e => e.hidden), true, 'not over a running round');
      await u.ctx.close();
      // The Settings hint: never on an American phone; once for a phone with no English region.
      const a = await modePage({ opts: { intro: 1, grouped: 1 } });
      assert.doesNotMatch(await a.pg.evaluate(() => judge('colour', 'color', 'us').note), /Settings/);
      await a.ctx.close();
      const d = await modePage({ locale: 'de-DE', languages: ['de-DE'], opts: { intro: 1, grouped: 1, spelling: { v: 'us', chosen: false } } });
      assert.doesNotMatch(await d.pg.evaluate(() => judge('colour', 'color', 'us').note), /Settings/, 'not used up where it is never shown (Look up, Sprint, reminders)');
      for (const want of [true, false]) { // shown in a round's feedback, once a run
        await d.pg.evaluate(() => { showTab('practice'); startRound(['color'], 'list'); });
        await d.pg.fill('#p-in', 'colour'); await d.pg.press('#p-in', 'Enter');
        assert.equal(/You can choose British or Canadian spelling in Settings\./.test(await text(d.pg, '#p-fb')), want, 'once a run');
        await d.pg.click('#p-next'); await d.pg.waitForFunction(() => spellProbe().phase === 'done');
      }
      await d.ctx.close();
      // Canadian spelling: kerb by voice or Shortcuts opens curb, with the note.
      const c = await modePage({ opts: gbOpts('ca') });
      await c.pg.evaluate(() => { showTab('lookup'); setLookMode('quick'); runAction({ type: 'lookup', word: 'kerb' }); });
      assert.equal(await text(c.pg, '#l-word'), 'curb');
      assert.match(await text(c.pg, '#l-homo'), /^kerb is the British spelling, for the roadside edge\. Canadian spelling uses curb\./);
      await c.ctx.close();
    });
    await check('spelling modes: UX round 3 fixes (letters after their own word, cues for British-spelled senses words, the American-mode headline)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('quick'); findSpelling('tire'); });
      assert.match(await pg.$eval('#l-homo .vh', e => e.textContent), /^ tyre: T\. Y\. R\. E\./, 'the word named before its letters');
      assert.equal(await pg.evaluate(() => senseCue('licence', 'gb')), 'The meaning asked: the noun.');
      await pg.evaluate(() => { showTab('practice'); startRound(['licence'], 'list'); });
      await pg.fill('#p-in', 'license'); await pg.click('#p-check');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Right word, other meaning');
      assert.match(await text(pg, '#p-fb'), /This one asked for: the noun\./);
      await ctx.close();
      const us = await modePage({ opts: { intro: 1, grouped: 1 } });
      await us.pg.evaluate(() => startRound(['tire'], 'list'));
      await us.pg.fill('#p-in', 'tyre'); await us.pg.click('#p-check');
      assert.equal(await text(us.pg, '#p-fb .verdict'), 'Right, in British spelling');
      await us.ctx.close();
    });
    await check('spelling modes: UX round 4 fixes (Learn mode copies the meaning typed, the summary, a cue after a switch, Also close)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('learn'); findSpelling('license'); });
      assert.equal(await pg.$eval('#l-copyuk', e => e.disabled), true, 'locked until typed');
      await pg.fill('#l-in', 'licence'); await pg.press('#l-in', 'Enter');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'l-copyuk', 'the Copy for the spelling typed');
      assert.equal(await pg.$eval('#l-copyuk', e => e.disabled), false);
      assert.match(await text(pg, '#l-copyuk'), /^Copy licence/);
      await pg.evaluate(() => findSpelling('license')); // the word itself typed: its own Copy
      await pg.fill('#l-in', 'license'); await pg.press('#l-in', 'Enter');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'l-copy');
      await pg.evaluate(() => { showTab('practice'); startRound(['licence', 'tire'], 'list'); });
      assert.match(await text(pg, '#p-ctx'), /The meaning asked: /);
      await pg.evaluate(() => setSpelling('us'));
      assert.match(await text(pg, '#p-ctx'), /The meaning asked: /, 'the word on screen keeps its cue: the change starts at the next word');
      await pg.evaluate(() => setSpelling('gb'));
      assert.match(await text(pg, '#p-ctx'), /The meaning asked: /, 'and back');
      for (let i = 0; i < 2; i++) { // licence answered with the other meaning, tire right
        const w = await pg.evaluate(() => spellProbe().cur);
        await pg.fill('#p-in', w === 'licence' ? 'license' : 'tire'); await pg.press('#p-in', 'Enter'); await pg.click('#p-next');
      }
      assert.equal(await text(pg, '#p-dline'), '1 on the first try, 1 with the other meaning');
      assert.doesNotMatch(await text(pg, '#p-dsub'), /tough|hints/);
      assert.match(await text(pg, '#p-rbody'), /Right word, other meaning.*spell the meaning asked/);
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('quick'); findSpelling('color'); });
      await pg.waitForTimeout(120);
      const say = await text(pg, '#l-say');
      if (/Also close/.test(say)) assert.match(say, /color: C\. O\. L\. O\. R\. colour: .*Also close/, 'the card text first');
      assert.doesNotMatch(say, /\.\./, 'no double stops');
      await ctx.close();
    });
    await check('spelling modes: UX round 5 nits (verdict in view, history, hint and other meaning, retype, kerb, programme, Look up card)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts() });
      await pg.click('#tab-lookup');
      await pg.evaluate(() => { setLookMode('learn'); findSpelling('license'); });
      await pg.fill('#l-in', 'licence'); await pg.press('#l-in', 'Enter');
      assert.match(await text(pg, '#l-verdict'), /^Yes\. Copy licence is unlocked above\. /, 'the verdict points to its Copy first');
      assert.equal(await pg.evaluate(() => document.activeElement.id), 'l-copyuk');
      await pg.evaluate(() => findSpelling('license'));
      await pg.fill('#l-in', 'license'); await pg.press('#l-in', 'Enter');
      assert.doesNotMatch(await text(pg, '#l-verdict'), /unlocked above/, 'not for the word itself');
      // A hint, then the other meaning: both in the summary. The history says "Other meaning".
      await pg.evaluate(() => { showTab('practice'); startRound(['licence'], 'list'); });
      await pg.click('#p-hintbtn');
      await pg.fill('#p-in', 'license'); await pg.press('#p-in', 'Enter');
      assert.match(await text(pg, '#p-fb'), /Right word, other meaning/);
      await pg.click('#p-next');
      assert.equal(await text(pg, '#p-dline'), '1 with a hint and the other meaning');
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.log')).at(-1).om), 1, 'kept on the row');
      await pg.evaluate(() => openWord('licence'));
      assert.match(await text(pg, '#wd-hist'), /Other meaning/);
      await pg.evaluate(() => document.getElementById('wordDlg').close());
      // A retype after a miss with the other meaning says which meaning was asked.
      await pg.evaluate(() => startRound(['tyre'], 'list'));
      await pg.fill('#p-in', 'tyer'); await pg.press('#p-in', 'Enter');
      await pg.click('#p-hide');
      await pg.fill('#p-in', 'tire'); await pg.press('#p-in', 'Enter');
      assert.match(await text(pg, '#p-fb'), /Got it.*This one asked for: on a wheel\./);
      // programme: no aside about Australia for British users.
      await pg.evaluate(() => startRound(['program'], 'list'));
      assert.match(await text(pg, '#p-ctx'), /The meaning asked: /);
      assert.doesNotMatch(await text(pg, '#p-ctx'), /Australia/);
      await ctx.close();
      // Canadian kerb by voice: the note once, no repeated "In British spelling" line.
      const c = await modePage({ opts: gbOpts('ca') });
      await c.pg.click('#tab-lookup');
      await c.pg.evaluate(() => showLookup(['kerb']));
      assert.match(await text(c.pg, '#l-homo'), /Canadian spelling uses curb/);
      assert.doesNotMatch(await text(c.pg, '#l-homo'), /In British spelling/);
      assert.match(await text(c.pg, '#l-copyuk'), /^Copy kerb/, 'its Copy stays');
      assert.doesNotMatch(await text(c.pg, '#l-say'), /In British spelling/);
      await c.ctx.close();
      // An upgrader's Look up card: never during a running round, and back after it.
      const u = await modePage({ opts: { intro: 1, grouped: 1, spelling: { v: 'us', chosen: false, card: 'gb' } } });
      assert.equal(await u.pg.$eval('#l-spellcard', e => e.hidden), false, 'shown before a round');
      await u.pg.evaluate(() => startRound(['because'], 'list'));
      assert.equal(await u.pg.$eval('#l-spellcard', e => e.hidden), true, 'not during it');
      await u.pg.fill('#p-in', 'because'); await u.pg.press('#p-in', 'Enter');
      await u.pg.waitForFunction(() => spellProbe().phase === 'done', null, { timeout: 4000 });
      assert.equal(await u.pg.$eval('#l-spellcard', e => e.hidden), false, 'back after it');
      await u.ctx.close();
    });
    await check('spelling modes: code review fixes (a mid-round change starts at the next word, the summary, the Settings line, searches, asked-for wording)', async () => {
      const { ctx, pg } = await modePage({ opts: gbOpts('us') });
      await pg.evaluate(() => { showTab('practice'); startRound(['color', 'license'], 'list'); });
      await pg.evaluate(() => setSpelling('gb'));
      assert.equal(await text(pg, '#o-spellsaid'), 'British spelling from the next word.');
      const first = await pg.evaluate(() => spellProbe().cur);
      assert.equal(await pg.evaluate(() => spellProbe().sp), 'us', 'the word on screen stays American');
      await pg.fill('#p-in', first === 'color' ? 'colour' : 'licence'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Right, in British spelling', 'judged as the American word it was asked as');
      await pg.click('#p-next');
      assert.equal(await pg.evaluate(() => spellProbe().sp), 'gb', 'the next word is British');
      const second = await pg.evaluate(() => spellProbe().cur);
      if (second === 'license') assert.match(await text(pg, '#p-ctx'), /The meaning asked: the verb/, 'license is the British verb');
      await pg.fill('#p-in', second === 'color' ? 'colour' : 'license'); await pg.press('#p-in', 'Enter');
      assert.equal(await text(pg, '#p-fb .verdict'), 'Correct');
      await pg.click('#p-next').catch(() => {});
      await pg.waitForFunction(() => spellProbe().phase === 'done');
      assert.match(await text(pg, '#p-rightchips'), first === 'color' ? /British and Canadian spellings accepted: colour \(color\)\./ : /British and Canadian spellings accepted: licence \(license\)\./, 'each answer in its own spelling');
      await pg.click('#gear');
      assert.equal(await text(pg, '#o-spellsaid'), '', 'the line is for one visit');
      await pg.evaluate(() => document.getElementById('settings').close());
      // An edited search box isn't searched (or logged) on a spelling change; the search that ran is.
      await pg.click('#tab-lookup');
      await pg.evaluate(() => findSpelling('colr'));
      await pg.fill('#l-guess', 'necesary');
      const n0 = await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups') || '[]').length);
      await pg.evaluate(() => setSpelling('us'));
      assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('sb.lookups') || '[]').length), n0, 'no look-up added');
      assert.doesNotMatch(await text(pg, '#l-sugg'), /necessary/, 'the edited text was not searched');
      // "This one asked for": no doubled "for".
      await pg.evaluate(() => setSpelling('gb'));
      assert.equal(await pg.evaluate(() => askedFor('cheque')), ' This one asked for: paying from a bank.');
      assert.doesNotMatch(await pg.evaluate(() => ['check', 'cheque', 'program', 'programme', 'meter', 'metre', 'tire', 'tyre', 'draft', 'draught', 'curb', 'kerb', 'story', 'storey', 'practice', 'practise', 'license', 'licence'].map(askedFor).join(' ')), /: for /);
      await ctx.close();
    });
    await check('spelling modes: code review round 2 (the shell region path, Canadian kerb from Siri, Anki meanings, recognition tags, American dialogue)', async () => {
      // A shell whose region() answers late on the first launch, then GB: offered with the card, never a silent switch.
      const ctx = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US' });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(`region: ${e.message}`));
      await pg.addInitScript(() => {
        const st = k => 'nat.' + k;
        window.LetterwisePlatform = { api: 1, name: 'ios',
          storage: { get: async k => localStorage.getItem(st(k)), set: async (k, v) => localStorage.setItem(st(k), v), remove: async k => localStorage.removeItem(st(k)) },
          region: () => new Promise(r => setTimeout(() => r('GB'), location.hash === '#slow' ? 900 : 0)) };
      });
      await pg.goto(url + '#slow'); await pg.waitForFunction(() => typeof spellProbe === 'function' && spellProbe().spelling);
      assert.equal((await pg.evaluate(() => spellProbe().spelling)).v, 'us', 'no answer in time: American for now');
      await pg.evaluate(() => runAction({ type: 'looked-up', word: 'necessary' })); // used on the first launch: still offered next time
      await pg.goto('about:blank'); await pg.goto(url); await pg.waitForFunction(() => typeof spellProbe === 'function' && spellProbe().spelling);
      const sp2 = await pg.evaluate(() => spellProbe().spelling);
      assert.deepEqual([sp2.v, sp2.card, !!sp2.retry], ['us', 'gb', false], 'the next launch offers British with the card, once');
      await ctx.close();
      // '' is an answer (neither region known): not treated as a timeout.
      const c2 = await browser.newContext({ serviceWorkers: 'block', locale: 'en-GB' });
      const p2 = await c2.newPage();
      await p2.addInitScript(() => { window.LetterwisePlatform = { api: 1, name: 'ios', storage: { get: async () => null, set: async () => {}, remove: async () => {} }, region: async () => '' }; });
      await p2.goto(url); await p2.waitForFunction(() => typeof spellProbe === 'function' && spellProbe().spelling);
      const sp3 = await p2.evaluate(() => spellProbe().spelling);
      assert.deepEqual([sp3.v, !!sp3.retry], ['gb', false], 'the browser languages decide, once');
      await c2.close();
      // Canadian: kerb from Siri is kept as curb.
      const c = await modePage({ opts: gbOpts('ca') });
      await c.pg.evaluate(() => runAction({ type: 'looked-up', word: 'kerb' }));
      assert.deepEqual(await c.pg.evaluate(() => spellProbe().lookups), ['curb']);
      assert.equal(await c.pg.evaluate(() => recLang()), 'en-CA');
      await c.ctx.close();
      // British: Anki says which meaning; recognition never uses a tag like en-MT.
      const b = await modePage({ opts: gbOpts(), store: { 'sb.lookups': [{ t: Date.now() - 864e5, w: 'license', ok: false, mode: 'quick' }] } });
      assert.match(await b.pg.evaluate(() => { document.getElementById('a-which') && (document.getElementById('a-which').value = 'lookups'); return ankiFile().text; }), /license\[\/anki:tts\]<div>Listen and spell the word\.<\/div><div>The meaning asked: the verb\.<\/div>/);
      await b.ctx.close();
      // American: "dialogue" opens as said, with dialog under it, and typing dialogue unlocks Copy.
      const a = await modePage({ opts: gbOpts('us') });
      await a.pg.click('#tab-lookup');
      await a.pg.evaluate(() => { setLookMode('learn'); showLookup(['dialogue']); });
      assert.equal(await a.pg.evaluate(() => document.getElementById('l-word').textContent.replace(/\s/g, '')), 'dialogue');
      assert.match(await text(a.pg, '#l-homo'), /Also spelled dialog\./);
      await a.pg.fill('#l-in', 'dialogue'); await a.pg.press('#l-in', 'Enter');
      assert.equal(await text(a.pg, '#l-verdict'), "Yes, that's it.");
      assert.deepEqual(await a.pg.evaluate(() => spellProbe().lookups), ['dialog'], 'history keeps the American key');
      assert.doesNotMatch(await text(a.pg, '#l-homo'), /Letterwise uses/, 'no note against the word on screen');
      await a.pg.evaluate(() => findSpelling('dialogue'));
      assert.equal(await a.pg.evaluate(() => document.getElementById('l-word').textContent.replace(/\s/g, '')), 'dialogue', 'typed, it opens its card too');
      await a.pg.evaluate(() => { runAction({ type: 'looked-up', word: 'programme' }); runAction({ type: 'looked-up', word: 'kerb' }); });
      assert.deepEqual((await a.pg.evaluate(() => spellProbe().lookups)).slice(-2), ['program', 'curb'], 'Siri in American mode keeps British-only words under the American word');
      await a.pg.evaluate(() => showLookup(['programme'])); // Shortcuts, a chip or a Did-you-mean button: the same word
      assert.equal(await a.pg.evaluate(() => document.getElementById('l-word').textContent.replace(/\s/g, '')), 'program');
      assert.match(await text(a.pg, '#l-homo'), /^Programme is the British spelling, for TV or an event\. Letterwise uses: program\./);
      await a.ctx.close();
    });
    await check('privacy page covers the web, Claude, iPhone and Android versions', async () => {
      const t = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
      for (const where of ['Web app', 'Claude version', 'iPhone app', 'Android app']) assert.ok(t.includes(`<b>${where}`), `${where} has its own entry`);
      assert.match(t, /On Android it is your phone's speech recognition service/);
      assert.match(t, /Android's own backup/);
    });

    assert.deepEqual(errors, [], 'page errors');
    console.log(`\n${passed} checks passed`);
  } catch (e) {
    console.error(`\nFAILED: ${e.message}\n${(e.stack || "").split("\n").find(l => l.includes("smoke.test.js")) || ""}`);
    if (errors.length) console.error('page errors:', errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
