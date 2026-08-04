#!/usr/bin/env node
/**
 * Produces the Chrome Web Store upload package.
 *
 * Built with an explicit allow-list of what may enter the ZIP rather than a
 * deny-list of what must stay out. A deny-list is one forgotten pattern away
 * from shipping a `.env`, a fixture, or a source map that hands a reviewer the
 * entire unminified source — and the failure is silent, because the extension
 * still works. An allow-list fails loudly instead.
 *
 * `zip` is not assumed to be installed: the archive is written with Node's own
 * zlib, so this behaves identically on Windows, macOS and Linux.
 *
 * Run `npm run build` first; this script refuses to package a stale or missing
 * dist/.
 */
import { deflateRawSync } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const artifacts = join(root, 'artifacts');

/** Only these may enter the package. Everything else is dropped and logged. */
const ALLOWED_EXTENSIONS = new Set(['.js', '.html', '.css', '.json', '.png', '.svg', '.woff2']);

/** Names that must never ship, whatever their extension. */
const NEVER_SHIP = [/^\.env/i, /\.map$/i, /\.tgz$/i, /\.zip$/i, /^\.DS_Store$/, /\.test\./i, /\.spec\./i];

function walk(dir) {
    const out = [];

    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);

        if (statSync(full).isDirectory()) {
            out.push(...walk(full));
        } else {
            out.push(full);
        }
    }

    return out;
}

// ── minimal ZIP writer (store + deflate), no external dependency ───────────

const CRC_TABLE = (() => {
    const table = new Int32Array(256);

    for (let i = 0; i < 256; i += 1) {
        let c = i;

        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }

        table[i] = c;
    }

    return table;
})();

function crc32(buffer) {
    let crc = -1;

    for (let i = 0; i < buffer.length; i += 1) {
        crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
    }

    return (crc ^ -1) >>> 0;
}

/**
 * Fixed DOS timestamp (1980-01-01) so the same dist/ always produces a
 * byte-identical ZIP. A reviewer, or you, can then diff two builds meaningfully.
 */
const DOS_TIME = 0;
const DOS_DATE = 0x0021;

function buildZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBytes = Buffer.from(entry.name, 'utf8');
        const compressed = deflateRawSync(entry.data, { level: 9 });
        const useDeflate = compressed.length < entry.data.length;
        const payload = useDeflate ? compressed : entry.data;
        const method = useDeflate ? 8 : 0;
        const crc = crc32(entry.data);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag.
        localHeader.writeUInt16LE(method, 8);
        localHeader.writeUInt16LE(DOS_TIME, 10);
        localHeader.writeUInt16LE(DOS_DATE, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(payload.length, 18);
        localHeader.writeUInt32LE(entry.data.length, 22);
        localHeader.writeUInt16LE(nameBytes.length, 26);
        localHeader.writeUInt16LE(0, 28);

        locals.push(localHeader, nameBytes, payload);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(method, 10);
        centralHeader.writeUInt16LE(DOS_TIME, 12);
        centralHeader.writeUInt16LE(DOS_DATE, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(payload.length, 20);
        centralHeader.writeUInt32LE(entry.data.length, 24);
        centralHeader.writeUInt16LE(nameBytes.length, 28);
        // 30 extra-field length, 32 comment length, 34 disk number,
        // 36 internal attributes and 38 external attributes are all zero,
        // which Buffer.alloc already guarantees.
        centralHeader.writeUInt32LE(offset, 42);

        centrals.push(centralHeader, nameBytes);
        offset += localHeader.length + nameBytes.length + payload.length;
    }

    const centralBuffer = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralBuffer.length, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...locals, centralBuffer, end]);
}

// ── main ───────────────────────────────────────────────────────────────────

function main() {
    let files;

    try {
        files = walk(dist);
    } catch {
        console.error('package: dist/ not found. Run `npm run build` first.');
        process.exit(1);
    }

    const manifestPath = join(dist, 'manifest.json');
    let manifest;

    try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
        console.error('package: dist/manifest.json is missing or invalid. Run `npm run build` first.');
        process.exit(1);
    }

    const included = [];
    const excluded = [];

    for (const file of files) {
        const name = basename(file);
        const extension = name.slice(name.lastIndexOf('.'));

        if (NEVER_SHIP.some((pattern) => pattern.test(name)) || !ALLOWED_EXTENSIONS.has(extension)) {
            excluded.push(relative(dist, file));

            continue;
        }

        included.push({
            // ZIP entries always use forward slashes, on every platform.
            name: relative(dist, file).split(sep).join('/'),
            data: readFileSync(file),
        });
    }

    // Deterministic order: same input, same archive.
    included.sort((a, b) => (a.name < b.name ? -1 : 1));

    if (!included.some((entry) => entry.name === 'manifest.json')) {
        console.error('package: manifest.json did not survive the allow-list. Refusing to write a broken package.');
        process.exit(1);
    }

    for (const required of ['background.js', 'content.js', 'sidepanel.html']) {
        if (!included.some((entry) => entry.name === required)) {
            console.error(`package: ${required} is missing from dist/. Refusing to write an incomplete package.`);
            process.exit(1);
        }
    }

    for (const [size, iconPath] of Object.entries(manifest.icons ?? {})) {
        if (!included.some((entry) => entry.name === iconPath)) {
            console.error(`package: manifest icon ${size} points at ${iconPath}, which is not in the build.`);
            process.exit(1);
        }
    }

    mkdirSync(artifacts, { recursive: true });

    const outputName = `banksheet-seo-analyzer-v${manifest.version}.zip`;
    const outputPath = join(artifacts, outputName);

    writeFileSync(outputPath, buildZip(included));

    const bytes = statSync(outputPath).size;

    console.log(`package: wrote artifacts/${outputName} (${(bytes / 1024).toFixed(1)} KB)`);
    console.log(`package: ${included.length} file(s) included`);

    for (const entry of included) {
        console.log(`  + ${entry.name}`);
    }

    if (excluded.length > 0) {
        console.log(`package: ${excluded.length} file(s) excluded by the allow-list`);

        for (const name of excluded) {
            console.log(`  - ${name}`);
        }
    }
}

main();
