/**
 * The injected extractor.
 *
 * This file is bundled on its own as a classic script and injected with
 * `chrome.scripting.executeScript` only when the user presses Analyze. It is
 * not a declared content script: nothing runs on any page until you ask for it.
 *
 * It runs in Chrome's isolated world, so it can read the rendered DOM but
 * shares no JavaScript state with the page. It reads; it never writes. It makes
 * no network request of any kind — the whole point of the extension is that the
 * page never leaves the machine.
 *
 * Re-injection is expected (the user can press Analyze repeatedly), so the
 * listener is registered exactly once and guarded by a flag on the isolated
 * world's globalThis.
 */
import { extractPage } from '@/audit/extractors/extract';
import { analysisError, analysisResult, isExtractPageRequest } from '@/messaging/contracts';

const INSTALLED_FLAG = '__banksheetSeoExtractorInstalled__';

type GuardedGlobal = typeof globalThis & { [INSTALLED_FLAG]?: true };

function install(): void {
    const scope = globalThis as GuardedGlobal;

    if (scope[INSTALLED_FLAG] === true) {
        return;
    }

    scope[INSTALLED_FLAG] = true;

    chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
        // Runtime validation before any field is read: this listener is
        // reachable from other extensions' messages and from a future version
        // of our own service worker.
        if (!isExtractPageRequest(message)) {
            return false;
        }

        try {
            const extraction = extractPage(document, document.location.href, window);
            sendResponse(analysisResult(extraction));
        } catch (error) {
            // The message never carries page content or a stack trace.
            sendResponse(
                analysisError(
                    'extraction_failed',
                    `The page could not be read (${error instanceof Error ? error.name : 'unknown error'}).`,
                ),
            );
        }

        // Responded synchronously; no need to hold the channel open.
        return false;
    });
}

install();
