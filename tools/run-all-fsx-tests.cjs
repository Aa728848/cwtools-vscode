/**
 * Discover and run `*.Tests.fsx` F# regression scripts under `src/` via
 * `dotnet fsi` from each script's own directory using bounded concurrency.
 *
 * Usage: `npm run test:fsx` or `node tools/run-all-fsx-tests.cjs [nameFilter]`
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const timeoutMs = 60000;

/**
 * @param {string} dir
 * @returns {string[]}
 */
function findTestScripts(dir) {
    /** @type {string[]} */
    const results = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...findTestScripts(fullPath));
        } else if (entry.isFile() && entry.name.endsWith('.Tests.fsx')) {
            results.push(fullPath);
        }
    }
    return results;
}

/**
 * @param {string} testPath
 * @returns {Promise<{ file: string, ok: boolean, timedOut: boolean, durationMs: number, stdout: string, stderr: string, error?: string }>}
 */
function runTestScript(testPath) {
    const relPath = path.relative(rootDir, testPath);
    const testDir = path.dirname(testPath);
    const testFile = path.basename(testPath);
    const testStart = Date.now();

    return new Promise((resolve) => {
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let settled = false;

        const child = spawn('dotnet', ['fsi', testFile], {
            cwd: testDir,
            env: { ...process.env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        const timer = setTimeout(() => {
            timedOut = true;
            child.kill();
        }, timeoutMs);

        child.stdout.setEncoding('utf-8');
        child.stderr.setEncoding('utf-8');
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });

        child.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ file: relPath, ok: false, timedOut, durationMs: Date.now() - testStart, stdout, stderr, error: err.message });
        });

        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ file: relPath, ok: code === 0 && !timedOut, timedOut, durationMs: Date.now() - testStart, stdout, stderr });
        });
    });
}

async function main() {
    const filterArg = process.argv[2] ? process.argv[2].toLowerCase() : null;
    const allTests = findTestScripts(srcDir).sort();
    const testsToRun = filterArg
        ? allTests.filter((t) => path.basename(t).toLowerCase().includes(filterArg))
        : allTests;

    if (testsToRun.length === 0) {
        console.error(`No test scripts found matching '${filterArg || ''}'.`);
        process.exit(1);
    }

    const cpuCount = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
    const rawJobs = Number.parseInt(process.env.FSX_JOBS || '', 10);
    const maxWorkers = Math.max(1, Math.min(testsToRun.length, Number.isFinite(rawJobs) && rawJobs > 0 ? rawJobs : Math.min(8, cpuCount)));

    console.log(`Discovered ${testsToRun.length} F# test script(s) (workers: ${maxWorkers})...`);
    console.log('='.repeat(70));

    const startTime = Date.now();
    const results = new Array(testsToRun.length);
    let nextIndex = 0;

    async function worker() {
        while (true) {
            const index = nextIndex++;
            if (index >= testsToRun.length) return;
            results[index] = await runTestScript(testsToRun[index]);
        }
    }

    await Promise.all(Array.from({ length: maxWorkers }, () => worker()));

    let passed = 0;
    let failed = 0;
    const failures = [];
    for (const r of results) {
        const sec = (r.durationMs / 1000).toFixed(2);
        if (r.ok) {
            passed++;
            console.log(`RUN  ${r.file}... PASS (${sec}s)`);
        } else {
            failed++;
            console.log(`RUN  ${r.file}... ${r.timedOut ? 'TIMEOUT' : 'FAIL'} (${sec}s)`);
            failures.push(r);
        }
    }

    const totalDurationSec = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log('='.repeat(70));

    if (failures.length > 0) {
        console.log('\nFailures detail:');
        for (const f of failures) {
            console.log(`\n--- [FAIL] ${f.file} ---`);
            if (f.error) console.error(f.error);
            if (f.stdout) console.log(f.stdout);
            if (f.stderr) console.error(f.stderr);
        }
    }

    console.log(`\nSummary: ${passed} passed, ${failed} failed (${testsToRun.length} total, ${totalDurationSec}s)`);
    if (failed > 0) process.exit(1);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
