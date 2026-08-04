import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * Second build pass: the injected extractor.
 *
 * `chrome.scripting.executeScript({ files: [...] })` executes the file as a
 * classic script in the tab's isolated world. Classic scripts cannot use ESM
 * `import`, so this entry is emitted as a single self-contained IIFE with
 * `inlineDynamicImports` on — no chunks, no imports, one file.
 *
 * `emptyOutDir` is false because this runs after the main build and must not
 * delete it. Build order is enforced by the `build` script in package.json.
 */
export default defineConfig({
    publicDir: false,
    resolve: {
        alias: { '@': resolve(__dirname, 'src') },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: false,
        sourcemap: false,
        target: 'es2022',
        rollupOptions: {
            input: resolve(__dirname, 'src/content/extract-entry.ts'),
            output: {
                format: 'iife',
                entryFileNames: 'content.js',
                inlineDynamicImports: true,
                // No exports at all: the file's only job is to install a
                // message listener as a side effect.
                exports: 'none',
            },
        },
    },
});
