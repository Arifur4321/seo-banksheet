/**
 * Background service worker.
 *
 * Deliberately small. It owns exactly three things:
 *
 *  1. Opening the side panel when the toolbar icon is clicked.
 *  2. Injecting the extractor into the active tab — only when the panel asks.
 *  3. Turning every failure mode into a message the panel can explain in
 *     English, rather than letting a raw Chrome error reach the user.
 *
 * It never analyses anything: rules and scoring run in the panel. It makes no
 * network request. It stores nothing about the page.
 *
 * On permissions: the extension holds no host permissions at all. Injection
 * relies on `activeTab`, which Chrome grants for the current tab when the user
 * invokes the extension from the toolbar and revokes on navigation. That is why
 * a failed injection is reported as "click the icon on this tab again" rather
 * than as a bug — it is the permission model working as designed.
 */
import {
    analysisError,
    extractPageRequest,
    isAnalysisResult,
    isAnalyzeRequest,
    isExtensionMessage,
    type AnalysisError,
    type AnalysisResult,
} from '@/messaging/contracts';
import { isRestrictedUrl, restrictionReason } from '@/shared/url';

/** File name produced by the content build. Kept in one place. */
const EXTRACTOR_BUNDLE = 'content.js';

/**
 * Clicking the action opens the side panel. Registered on install and on every
 * worker start, because a service worker is terminated and restarted freely and
 * must be able to rebuild its own state each time.
 */
function configureSidePanel(): void {
    chrome.sidePanel
        ?.setPanelBehavior?.({ openPanelOnActionClick: true })
        .catch(() => {
            // Older Chrome without the side panel API: the manifest declares a
            // minimum version, so this is a belt-and-braces guard rather than a
            // supported path. Nothing to report to the user.
        });
}

configureSidePanel();
chrome.runtime.onInstalled.addListener(configureSidePanel);

function errorFor(code: AnalysisError['code'], message: string): AnalysisError {
    return analysisError(code, message);
}

/**
 * Inject the extractor and ask it for a snapshot.
 *
 * Every branch returns a typed message. Nothing here throws into the message
 * channel, because an unhandled rejection in a service worker surfaces to the
 * panel as a bare "message port closed" with no explanation.
 */
async function analyzeTab(tabId: number): Promise<AnalysisResult | AnalysisError> {
    let tab: chrome.tabs.Tab;

    try {
        tab = await chrome.tabs.get(tabId);
    } catch {
        return errorFor(
            'no_active_tab',
            'That tab is no longer open. Switch to the page you want to analyze and try again.',
        );
    }

    const url = tab.url ?? '';

    if (url === '') {
        return errorFor(
            'restricted_page',
            'This tab’s address is not visible to the extension. Click the BankSheet SEO icon while the page is open, then press Analyze.',
        );
    }

    if (isRestrictedUrl(url)) {
        return errorFor('restricted_page', restrictionReason(url));
    }

    try {
        await chrome.scripting.executeScript({
            target: { tabId, allFrames: false },
            files: [EXTRACTOR_BUNDLE],
        });
    } catch {
        return errorFor(
            'injection_failed',
            'The page could not be read. Chrome grants access only to the tab you invoked the extension on, and that access ends when the tab navigates. Click the BankSheet SEO toolbar icon on this page, then press Analyze again.',
        );
    }

    let response: unknown;

    try {
        response = await chrome.tabs.sendMessage(tabId, extractPageRequest());
    } catch {
        return errorFor(
            'extraction_failed',
            'The page stopped responding during analysis — it may have navigated or been closed. Reload it and try again.',
        );
    }

    if (isAnalysisResult(response)) {
        return response;
    }

    if (isExtensionMessage(response) && response.type === 'ANALYSIS_ERROR') {
        return response as AnalysisError;
    }

    return errorFor('extraction_failed', 'The page returned an unexpected response and was not analyzed.');
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isAnalyzeRequest(message)) {
        // Unknown or malformed messages are ignored rather than answered.
        return false;
    }

    analyzeTab(message.tabId)
        .then(sendResponse)
        .catch(() => {
            sendResponse(errorFor('unknown', 'The analysis could not be completed. Please try again.'));
        });

    // Async response: the channel must stay open.
    return true;
});
