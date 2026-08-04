import { describe, expect, it } from 'vitest';
import {
    analysisError,
    analysisProgress,
    analysisResult,
    analyzeRequest,
    extractPageRequest,
    isAnalysisError,
    isAnalysisProgress,
    isAnalysisResult,
    isAnalyzeRequest,
    isExtensionMessage,
    isExtractPageRequest,
    PROTOCOL_VERSION,
} from '@/messaging/contracts';
import { extractFixture } from './fixtures/load';

describe('message envelope validation', () => {
    it('accepts a well-formed envelope of the current protocol', () => {
        expect(isExtensionMessage({ protocol: PROTOCOL_VERSION, type: 'PING' })).toBe(true);
    });

    it.each([
        [null, 'null'],
        [undefined, 'undefined'],
        ['PING', 'a bare string'],
        [42, 'a number'],
        [[{ protocol: 1, type: 'PING' }], 'an array'],
        [{ type: 'PING' }, 'a message with no protocol field'],
        [{ protocol: PROTOCOL_VERSION + 1, type: 'PING' }, 'a future protocol version'],
        [{ protocol: PROTOCOL_VERSION, type: 'DROP_TABLE' }, 'an unknown type'],
        [{ protocol: '1', type: 'PING' }, 'a string protocol version'],
    ])('rejects %s (%s)', (value, _description) => {
        expect(isExtensionMessage(value)).toBe(false);
    });
});

describe('analyze request guard', () => {
    it('accepts a constructed request', () => {
        expect(isAnalyzeRequest(analyzeRequest(7))).toBe(true);
    });

    it.each([
        { protocol: PROTOCOL_VERSION, type: 'ANALYZE_ACTIVE_TAB' },
        { protocol: PROTOCOL_VERSION, type: 'ANALYZE_ACTIVE_TAB', tabId: '7' },
        { protocol: PROTOCOL_VERSION, type: 'ANALYZE_ACTIVE_TAB', tabId: 7.5 },
        { protocol: PROTOCOL_VERSION, type: 'ANALYZE_ACTIVE_TAB', tabId: null },
    ])('rejects a malformed tabId: %o', (value) => {
        expect(isAnalyzeRequest(value)).toBe(false);
    });
});

describe('extract request guard', () => {
    it('accepts only the exact extraction request', () => {
        expect(isExtractPageRequest(extractPageRequest())).toBe(true);
        expect(isExtractPageRequest(analyzeRequest(1))).toBe(false);
        expect(isExtractPageRequest({ type: 'EXTRACT_PAGE' })).toBe(false);
    });
});

describe('progress guard', () => {
    it('accepts valid stages and percentages', () => {
        expect(isAnalysisProgress(analysisProgress('extracting', 50))).toBe(true);
        expect(isAnalysisProgress(analysisProgress('scoring', 0))).toBe(true);
        expect(isAnalysisProgress(analysisProgress('scoring', 100))).toBe(true);
    });

    it.each([
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage: 'thinking', percent: 10 },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage: 'scoring', percent: 101 },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage: 'scoring', percent: -1 },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage: 'scoring', percent: Number.NaN },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage: 'scoring' },
    ])('rejects out-of-range or unknown progress: %o', (value) => {
        expect(isAnalysisProgress(value)).toBe(false);
    });
});

describe('result guard', () => {
    it('accepts a real extraction', () => {
        expect(isAnalysisResult(analysisResult(extractFixture('well-optimized')))).toBe(true);
    });

    it.each([
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_RESULT' },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_RESULT', extraction: null },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_RESULT', extraction: 'text' },
        { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_RESULT', extraction: { url: 'x' } },
        {
            protocol: PROTOCOL_VERSION,
            type: 'ANALYSIS_RESULT',
            extraction: { url: 'x', meta: {}, headings: 'not an array', links: [], images: [], content: {}, technical: {}, performance: {} },
        },
    ])('rejects a structurally wrong payload: %o', (value) => {
        expect(isAnalysisResult(value)).toBe(false);
    });
});

describe('error guard', () => {
    it('accepts every documented error code', () => {
        for (const code of ['restricted_page', 'no_active_tab', 'injection_failed', 'extraction_failed', 'unknown'] as const) {
            expect(isAnalysisError(analysisError(code, 'message'))).toBe(true);
        }
    });

    it('rejects an unknown code or a non-string message', () => {
        expect(isAnalysisError({ protocol: PROTOCOL_VERSION, type: 'ANALYSIS_ERROR', code: 'oops', message: 'x' })).toBe(false);
        expect(isAnalysisError({ protocol: PROTOCOL_VERSION, type: 'ANALYSIS_ERROR', code: 'unknown', message: 5 })).toBe(false);
    });
});

describe('constructors', () => {
    it('always stamp the protocol version', () => {
        expect(analyzeRequest(1).protocol).toBe(PROTOCOL_VERSION);
        expect(extractPageRequest().protocol).toBe(PROTOCOL_VERSION);
        expect(analysisProgress('injecting', 1).protocol).toBe(PROTOCOL_VERSION);
        expect(analysisError('unknown', 'x').protocol).toBe(PROTOCOL_VERSION);
    });
});
