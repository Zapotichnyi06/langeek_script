# Langeek vocabulary export

Export the **B1 vocabulary category** on Langeek to one UTF-8 CSV per lesson using Puppeteer. Each row contains `LessonName`, `Word`, `Definition`, and `PartOfSpeech`.

## Setup

Requires Node.js 22 or later. Run installation commands from the repository root:

```sh
npm ci
```

Puppeteer installs its compatible browser during setup. Dependencies are restored from the root lockfile; `node_modules` and local IDE files are excluded from Git.

## Run

```sh
npm start
npm start -- --headless --output-dir ./exports
npm start -- --help
```

The default starts a visible browser, matching the original script. `--headless` runs without a browser window. The output folder defaults to `output/` and is created when needed. Files are named `LevelB1_Lesson1.csv`, `LevelB1_Lesson2.csv`, and so on. Re-running the export overwrites those generated filenames in the selected folder.

The entry point is `general/scrapeToCsv.js`: it is plain CommonJS JavaScript and needs no TypeScript compiler. Importing it as a module does not start a browser.

Only unique lesson links on `langeek.co` are visited. The script closes its browser even when navigation or writing a file fails. A listing without lesson links, or a run that exports no lessons, exits with an error so blocked/changed pages do not appear to be a successful export.

Exit codes: `0` for success/help, `1` for an export failure, and `2` for invalid command-line arguments. Errors are written to stderr. Navigation has a 30-second timeout; missing vocabulary cards are skipped after five seconds.

## Tests

```sh
PUPPETEER_SKIP_DOWNLOAD=true npm ci
npm test
```

Tests use an injected browser and local fixture data. They check CSV escaping, lesson-link filtering, output paths, CLI errors, and browser cleanup. They do not contact Langeek or launch Chrome. GitHub Actions runs the tests on Node.js 22 and 24.

The site selectors and B1 category URL remain based on the original scraper. Page markup and site access can change; a passing fixture test does not verify the current live website. Use the exporter only for content you are permitted to access.
