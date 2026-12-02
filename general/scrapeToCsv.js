const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const START_URL = 'https://langeek.co/en/vocab/category/7/b1-level';
const CARD_SELECTOR = '.tw-p-4.lg\\:tw-p-6.tw-shadow-2.tw-rounded-3xl.tw-flex.tw-flex-col.tw-justify-between.tw-bg-item-background';

function lessonLinksFrom(links) {
    const seen = new Set();
    return links.filter(({ url }) => {
        try {
            const parsed = new URL(url);
            parsed.hash = '';
            if (parsed.origin !== new URL(START_URL).origin || !parsed.pathname.includes('/subcategory/')) return false;
            if (seen.has(parsed.href)) return false;
            seen.add(parsed.href);
            return true;
        } catch { return false; }
    });
}

function toCsv(rows) {
    const quote = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    return ['LessonName,Word,Definition,PartOfSpeech', ...rows.map(row =>
        [row.lessonName, row.word, row.definition, row.partOfSpeech].map(quote).join(',')
    )].join('\r\n') + '\r\n';
}

function parseOptions(args) {
    const { values } = parseArgs({
        args,
        options: {
            'output-dir': { type: 'string', default: 'output' },
            headless: { type: 'boolean', default: false },
            help: { type: 'boolean', short: 'h', default: false },
        },
    });
    if (!values['output-dir'].trim()) throw new Error('Output directory must not be empty.');
    return { outputDir: path.resolve(values['output-dir']), headless: values.headless, help: values.help };
}

async function scrape(options, dependencies = {}) {
    const launch = dependencies.launch ?? (settings => require('puppeteer').launch(settings));
    const writeFile = dependencies.writeFile ?? fs.writeFileSync;
    const mkdir = dependencies.mkdir ?? fs.mkdirSync;
    const logger = dependencies.logger ?? console;
    mkdir(options.outputDir, { recursive: true });
    const browser = await launch({ headless: options.headless, slowMo: options.headless ? 0 : 50 });
    try {
        const page = await browser.newPage();
        page.setDefaultNavigationTimeout(30_000);
        await page.goto(START_URL, { waitUntil: 'networkidle2' });
        const links = lessonLinksFrom(await page.$$eval('a[href*="/subcategory/"]', anchors =>
            anchors.map(anchor => ({ text: (anchor.textContent ?? '').trim(), url: anchor.href }))
        ));
        if (links.length === 0) throw new Error("No lesson links found; the page layout or access may have changed.");
        logger.log(`Found ${links.length} unique lessons.`);
        let saved = 0;
        for (const [index, { text: lessonName, url }] of links.entries()) {
            await page.goto(url, { waitUntil: 'networkidle2' });
            try {
                await page.waitForSelector(CARD_SELECTOR, { timeout: 5000 });
            } catch (error) {
                if (error.name !== 'TimeoutError') throw error;
                logger.warn(`No vocabulary cards found in "${lessonName}"; skipped.`);
                continue;
            }
            const rows = await page.$$eval(CARD_SELECTOR, (cards, lesson) => cards.map(card => {
                const read = selector => (card.querySelector(selector)?.textContent ?? '').trim();
                return {
                    lessonName: lesson,
                    word: read('.tw-text-sm.sm\\:tw-text-lg.tw-font-text-bold.tw-block-1.tw-mb-3'),
                    definition: read('p.tw-text-base'),
                    partOfSpeech: read('[class*="tw-text-pos-"].tw-font-text-bold.tw-mb-3'),
                };
            }), lessonName);
            if (rows.length === 0) continue;
            const destination = path.join(options.outputDir, `LevelB1_Lesson${index + 1}.csv`);
            writeFile(destination, toCsv(rows), 'utf8');
            saved += 1;
            logger.log(`Saved ${rows.length} cards to ${destination}`);
        }
        if (saved === 0) throw new Error("No lesson files were exported.");
        return saved;
    } finally {
        await browser.close();
    }
}

async function main(args = process.argv.slice(2), dependencies = {}) {
    const logger = dependencies.logger ?? console;
    let options;
    try { options = parseOptions(args); }
    catch (error) { logger.error(error.message); return 2; }
    if (options.help) {
        logger.log('Usage: npm start -- [--output-dir output] [--headless]\nExport B1 vocabulary lessons to CSV. Existing generated filenames are overwritten.');
        return 0;
    }
    try {
        const count = await scrape(options, dependencies);
        logger.log(`Saved ${count} lesson files.`);
        return 0;
    } catch (error) {
        logger.error(`Export failed: ${error.message}`);
        return 1;
    }
}

module.exports = { START_URL, CARD_SELECTOR, lessonLinksFrom, toCsv, parseOptions, scrape, main };
if (require.main === module) main().then(code => { process.exitCode = code; });
