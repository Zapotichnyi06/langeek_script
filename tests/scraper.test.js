const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { START_URL, CARD_SELECTOR, lessonLinksFrom, toCsv, parseOptions, scrape, main } = require('../general/scrapeToCsv');

const logger = { log() {}, warn() {}, error() {} };
const links = [{ text: 'Everyday life', url: 'https://langeek.co/en/vocab/subcategory/1/example' }];
function fixture(overrides = {}) {
    const writes = [], visits = [];
    const page = {
        setDefaultNavigationTimeout(value) { assert.equal(value, 30_000); },
        async goto(url) { visits.push(url); },
        async waitForSelector() {},
        async $$eval(selector, callback, lesson) {
            if (selector !== CARD_SELECTOR) return links;
            const card = { querySelector(query) { return { textContent: query === 'p.tw-text-base' ? 'a "quoted", definition\nnext line' : 'word' }; } };
            return callback([card], lesson);
        },
        ...overrides,
    };
    const browser = { closed: 0, async newPage() { return page; }, async close() { this.closed += 1; } };
    return { browser, writes, visits, dependencies: {
        logger, async launch() { return browser; }, mkdir() {},
        writeFile(...args) { writes.push(args); },
    } };
}
const options = { outputDir: path.resolve('test-output'), headless: true };

test('CSV preserves quotes, commas, line breaks and Unicode', () => {
    const csv = toCsv([{ lessonName: 'Кухня', word: 'say "hi"', definition: 'a,b\nline', partOfSpeech: 'noun' }]);
    assert.equal(csv, 'LessonName,Word,Definition,PartOfSpeech\r\n"Кухня","say ""hi""","a,b\nline","noun"\r\n');
});

test('lesson discovery deduplicates URLs and ignores other sites and malformed links', () => {
    const selected = lessonLinksFrom([...links, ...links, { text: 'same', url: links[0].url + '#fragment' },
        { text: 'outside', url: 'https://example.com/subcategory/1' }, { text: 'bad', url: 'not a URL' }]);
    assert.equal(selected.length, 1);
    assert.equal(selected[0].url, links[0].url);
});

test('CLI resolves output options and rejects unknown or empty options', () => {
    assert.equal(parseOptions(['--headless', '--output-dir', 'exports']).headless, true);
    assert.equal(parseOptions(['--output-dir', 'exports']).outputDir, path.resolve('exports'));
    assert.throws(() => parseOptions(['--unknown']));
    assert.throws(() => parseOptions(['--output-dir', '']));
});

test('scraper exports a matching CSV and closes the browser', async () => {
    const f = fixture();
    assert.equal(await scrape(options, f.dependencies), 1);
    assert.deepEqual(f.visits, [START_URL, links[0].url]);
    assert.equal(f.writes[0][0], path.join(options.outputDir, 'LevelB1_Lesson1.csv'));
    assert.match(f.writes[0][1], /""quoted""/);
    assert.equal(f.writes[0][2], 'utf8');
    assert.equal(f.browser.closed, 1);
});

test('navigation and filesystem failures still close the browser', async () => {
    for (const kind of ['navigation', 'write']) {
        const f = fixture(kind === 'navigation' ? { async goto() { throw new Error('navigation failed'); } } : {});
        if (kind === 'write') f.dependencies.writeFile = () => { throw new Error('write failed'); };
        await assert.rejects(scrape(options, f.dependencies), /failed/);
        assert.equal(f.browser.closed, 1);
    }
});

test('failure to create a page closes the launched browser', async () => {
    const f = fixture();
    f.browser.newPage = async () => { throw new Error('page failed'); };
    await assert.rejects(scrape(options, f.dependencies), /page failed/);
    assert.equal(f.browser.closed, 1);
});

test('an empty or blocked listing is a failure, not a successful empty export', async () => {
    const f = fixture({ async $$eval() { return []; } });
    await assert.rejects(scrape(options, f.dependencies), /No lesson links/);
    assert.equal(f.browser.closed, 1);
});

test('missing cards do not produce a misleading success when nothing was exported', async () => {
    const f = fixture({ async waitForSelector() { const e = new Error('missing'); e.name = 'TimeoutError'; throw e; } });
    await assert.rejects(scrape(options, f.dependencies), /No lesson files/);
    assert.equal(f.writes.length, 0);
    assert.equal(f.browser.closed, 1);
});

test('unexpected selector failures propagate instead of being treated as an empty lesson', async () => {
    const f = fixture({ async waitForSelector() { throw new Error('page disconnected'); } });
    await assert.rejects(scrape(options, f.dependencies), /page disconnected/);
    assert.equal(f.browser.closed, 1);
});

test('help and invalid CLI arguments do not launch a browser', async () => {
    const dependencies = { logger, launch() { assert.fail('browser should not launch'); } };
    assert.equal(await main(['--help'], dependencies), 0);
    assert.equal(await main(['--unknown'], dependencies), 2);
});
