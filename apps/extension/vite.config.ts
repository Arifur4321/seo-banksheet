import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Every entry point is bundled locally. Nothing is fetched at runtime — a
 * Manifest V3 hard requirement and a Chrome Web Store review blocker if broken.
 *
 * This config builds the two module entry points: the side panel (an HTML
 * document plus its React bundle) and the service worker. The injected
 * extractor is built separately by `vite.content.config.ts`, because a file
 * handed to `chrome.scripting.executeScript` runs as a classic script and
 * cannot contain ESM imports.
 */

/** Copy the manifest into dist so the built folder is directly loadable. */
function copyManifest(): Plugin {
    return {
        name: 'banksheet-copy-manifest',
        apply: 'build',
        closeBundle() {
            copyFileSync(resolve(__dirname, 'manifest.json'), resolve(__dirname, 'dist/manifest.json'));
        },
    };
}

export default defineConfig({
    plugins: [react(), copyManifest()],
    // Relative asset URLs, so the built folder works unchanged whatever
    // extension id Chrome assigns it.
    base: './',
    // public/ is copied verbatim into dist/, which is how icons/ gets there.
    publicDir: 'public',
    resolve: {
        alias: { '@': resolve(__dirname, 'src') },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        // Source maps would ship readable source into the store package.
        sourcemap: false,
        target: 'es2022',
        // Vite's modulepreload polyfill fetches preload targets in browsers
        // without native support. The manifest requires Chrome 116, which has
        // it — and shipping the polyfill would put a fetch() call in a bundle
        // whose whole selling point is that it never makes a request.
        modulePreload: { polyfill: false },
        rollupOptions: {
            input: {
                sidepanel: resolve(__dirname, 'sidepanel.html'),
                background: resolve(__dirname, 'src/background/service-worker.ts'),
            },
            output: {
                entryFileNames: (chunk) =>
                    chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
                chunkFileNames: 'assets/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
            },
        },
    },
    test: {
        environment: 'jsdom',
        globals: true,
        include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
        setupFiles: ['tests/setup.ts'],
    },
});
