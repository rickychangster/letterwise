// End-to-end smoke test. Serves the repo, opens index.html in headless
// Chromium with fake Claude capabilities (Google Sheets, dictation,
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
const TYPES = { '.html': 'text/html', '.json': 'application/json' };

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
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
  const sheet = {
    Practice: [
      ['2026-12-20 9:00:01', 'necessary', 'neccesary', 'Wrong', 'Double letters', 'practice'],
      ['2026-12-20 9:00:01', 'necessary', 'neccesary', 'Wrong', 'Double letters', 'practice'], // duplicate row
      ['2026-12-20 9:01:00', 'rhythm', 'rhythm', 'Correct', '', 'practice'],
    ],
  };
  let onFinal = () => {}, onState = () => {};
  const caps = {
    mcp: {
      callTool: async (server, tool, input) => {
        window.__calls.push({ server, tool, input });
        if (tool === 'get_values') {
          const tab = input.range.split('!')[0];
          return { payload: sheet[tab] ? { range: input.range, values: sheet[tab] } : { range: input.range } };
        }
        return { payload: {} };
      },
    },
    dictation: {
      start: async () => { onState({ state: 'listening' }); setTimeout(() => { onFinal({ text: window.__say }); onState({ state: 'idle' }); }, 20); },
      stop: async () => {},
      onPartial() {}, onFinal(f) { onFinal = f; }, onState(f) { onState = f; },
    },
    downloads: { save: async r => { window.__saved = r; return { status: 'saved' }; } },
  };
  window.claude = { use: async name => caps[name] ?? null };
  if (window.speechSynthesis) window.speechSynthesis.speak = () => {};
}

(async () => {
  const server = await serve();
  const url = `http://localhost:${server.address().port}/index.html`;
  const browser = await chromium.launch();
  const errors = [];
  let passed = 0;
  const check = async (name, fn) => { await fn(); passed++; console.log(`  ok  ${name}`); };

  try {
    const page = await browser.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(fakeClaude);

    // The public build has no sheet ID, so set one the way a user would.
    await page.goto(url);
    await page.click('#tab-progress');
    await page.fill('#o-sheet', 'https://docs.google.com/spreadsheets/d/TEST_SHEET_ID/edit');
    await page.click('#o-save');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('Google Sheet'));
    await page.waitForFunction(() => document.getElementById('s-tricky').textContent.length > 0);

    await check('reads history from the sheet and drops duplicate rows', async () => {
      assert.equal(await page.inputValue('#o-sheet'), 'TEST_SHEET_ID');
      assert.equal((await page.textContent('#s-tricky')).trim(), 'necessary');
      await page.click('#tab-progress');
      assert.match(await page.textContent('#g-nums'), /^2answers given/);
    });

    await check('a wrong answer is logged as text and must be retyped', async () => {
      await page.click('#tab-practice');
      await page.click('#p-go');
      await page.fill('#p-in', '=1+1');
      await page.press('#p-in', 'Enter');
      const word = await page.$eval('#p-fb .diff', e => e.textContent);
      const appends = await page.evaluate(() => window.__calls.filter(c => c.tool === 'append_values'));
      const practice = appends.find(c => c.input.range === 'Practice!A1').input.values[0];
      assert.equal(practice[2], "'=1+1", 'typed text must be quoted so Sheets keeps it as text');
      assert.equal(practice[3], 'Wrong');
      assert.ok(appends.some(c => c.input.range === 'Missed!A1'));
      await page.fill('#p-in', 'not it');
      await page.press('#p-in', 'Enter');
      assert.equal(await page.textContent('#p-count'), '1 / 20', 'stays on the word until retyped');
      await page.fill('#p-in', word);
      await page.press('#p-in', 'Enter');
      assert.equal(await page.textContent('#p-count'), '2 / 21');
    });

    await check('voice look-up shows sound-alike words and logs the look-up', async () => {
      await page.click('#tab-lookup');
      await page.evaluate(() => { window.__say = 'Principle.'; });
      await page.click('#l-mic');
      await page.waitForFunction(() => document.getElementById('l-word').textContent === 'principle');
      assert.match(await page.textContent('#l-homo'), /principal: head of a school/);
      await page.fill('#l-in', 'principle');
      await page.press('#l-in', 'Enter');
      assert.equal(await page.isDisabled('#l-copy'), false);
      const look = await page.evaluate(() => window.__calls.filter(c => c.tool === 'append_values' && c.input.range === 'Lookups!A1'));
      assert.deepEqual(look.at(-1).input.values[0].slice(1), ["'principle", 'Yes']);
    });

    await check('sound-it-out search finds words outside the practice list', async () => {
      await page.waitForFunction(() => fetch('dict.json').then(() => true));
      for (const [guess, want] of [['pnumonia', 'pneumonia'], ['choclate', 'chocolate'], ['rong', 'wrong'], ['sizzors', 'scissors']]) {
        await page.fill('#l-guess', guess);
        await page.press('#l-guess', 'Enter');
        const top = await page.$$eval('#l-sugg [data-w]', bs => bs.slice(0, 3).map(b => b.textContent));
        assert.ok(top.includes(want), `${guess} should suggest ${want}, got ${top}`);
      }
    });

    await check('Anki export has import headers and spoken cards', async () => {
      await page.click('#tab-anki');
      await page.selectOption('#a-which', 'both');
      await page.click('#a-dl');
      const saved = await page.evaluate(() => window.__saved);
      assert.match(saved.filename, /\.txt$/);
      const lines = saved.data.trim().split('\n');
      assert.equal(lines[2], '#notetype:Basic (type in the answer)');
      assert.ok(lines.some(l => l.startsWith('[anki:tts lang=en_US]necessary[/anki:tts]')));
      // The round may have re-asked "necessary", so match its fix-it card by the
      // spoken word rather than by which misspelling it shows.
      const fix = lines.find(l => l.endsWith(' fixit') && l.includes('[anki:tts lang=en_US]necessary[/anki:tts]\tnecessary\t'));
      assert.ok(fix && fix.startsWith('<div>Fix this spelling:</div>'), 'fix-it card for a missed word');
    });

    await check('fits a phone screen without sideways scrolling', async () => {
      await page.setViewportSize({ width: 360, height: 800 });
      for (const tab of ['practice', 'lookup', 'anki', 'progress']) {
        await page.click(`#tab-${tab}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), `${tab} is wider than the screen`);
      }
    });

    await check('works as a plain web page with no Claude features', async () => {
      const plain = await browser.newPage();
      plain.on('pageerror', e => errors.push(e.message));
      await plain.goto(url);
      await plain.waitForFunction(() => document.getElementById('status').textContent === 'Saving on this device');
      await plain.click('#p-go');
      assert.equal(await plain.textContent('#p-count'), '1 / 20');
      await plain.close();
    });

    assert.deepEqual(errors, [], 'page errors');
    console.log(`\n${passed} checks passed`);
  } catch (e) {
    console.error(`\nFAILED: ${e.message}`);
    if (errors.length) console.error('page errors:', errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
