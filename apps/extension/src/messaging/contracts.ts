/**
 * Typed message contracts between the side panel, the service worker and the
 * injected extractor.
 *
 * Every inbound message is validated at runtime by the guards below before any
 * field is read. Static types alone are not a boundary: a message can arrive
 * from a compromised page context or a future version of the extension, so the
 * type system is treated as documentation and the guards as the enforcement.
 */
import type { PageExtraction } from '@/audit/types/extraction';

export const PROTOCOL_VERSION = 1;

export type MessageType =
    | 'PING'
    | 'PONG'
    | 'ANALYZE_ACTIVE_TAB'
    | 'EXTRACT_PAGE'
    | 'ANALYSIS_PROGRESS'
    | 'ANALYSIS_RESULT'
    | 'ANALYSIS_ERROR';

interface BaseMessage {
    readonly protocol: number;
    readonly type: MessageType;
}

export interface PingMessage extends BaseMessage {
    readonly type: 'PING';
}

export interface PongMessage extends BaseMessage {
    readonly type: 'PONG';
}

export interface AnalyzeRequest extends BaseMessage {
    readonly type: 'ANALYZE_ACTIVE_TAB';
    readonly tabId: number;
}

/**
 * Sent by the service worker to the injected extractor, which replies with an
 * ANALYSIS_RESULT. A separate round trip rather than reading the return value
 * of `executeScript`: the completion value of a bundled script is an artefact
 * of how the bundler happened to emit it, and depending on it would break on a
 * bundler upgrade with no test able to catch it.
 */
export interface ExtractPageRequest extends BaseMessage {
    readonly type: 'EXTRACT_PAGE';
}

export type ProgressStage = 'injecting' | 'extracting' | 'evaluating' | 'scoring';

export interface AnalysisProgress extends BaseMessage {
    readonly type: 'ANALYSIS_PROGRESS';
    readonly stage: ProgressStage;
    /** 0–100, monotonically increasing within one run. */
    readonly percent: number;
}

export interface AnalysisResult extends BaseMessage {
    readonly type: 'ANALYSIS_RESULT';
    readonly extraction: PageExtraction;
}

export type AnalysisErrorCode =
    | 'restricted_page'
    | 'no_active_tab'
    | 'injection_failed'
    | 'extraction_failed'
    | 'unknown';

export interface AnalysisError extends BaseMessage {
    readonly type: 'ANALYSIS_ERROR';
    readonly code: AnalysisErrorCode;
    /** Safe to display: never contains page content or a stack trace. */
    readonly message: string;
}

export type ExtensionMessage =
    | PingMessage
    | PongMessage
    | AnalyzeRequest
    | ExtractPageRequest
    | AnalysisProgress
    | AnalysisResult
    | AnalysisError;

// ── runtime validation ──────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True only for a well-formed envelope of the protocol version we speak. */
export function isExtensionMessage(value: unknown): value is ExtensionMessage {
    if (!isRecord(value)) {
        return false;
    }

    if (value.protocol !== PROTOCOL_VERSION) {
        return false;
    }

    const types: readonly MessageType[] = [
        'PING',
        'PONG',
        'ANALYZE_ACTIVE_TAB',
        'EXTRACT_PAGE',
        'ANALYSIS_PROGRESS',
        'ANALYSIS_RESULT',
        'ANALYSIS_ERROR',
    ];

    return typeof value.type === 'string' && types.includes(value.type as MessageType);
}

export function isAnalyzeRequest(value: unknown): value is AnalyzeRequest {
    return (
        isExtensionMessage(value) &&
        value.type === 'ANALYZE_ACTIVE_TAB' &&
        typeof (value as AnalyzeRequest).tabId === 'number' &&
        Number.isInteger((value as AnalyzeRequest).tabId)
    );
}

export function isExtractPageRequest(value: unknown): value is ExtractPageRequest {
    return isExtensionMessage(value) && value.type === 'EXTRACT_PAGE';
}

export function isAnalysisProgress(value: unknown): value is AnalysisProgress {
    if (!isExtensionMessage(value) || value.type !== 'ANALYSIS_PROGRESS') {
        return false;
    }

    const message = value as AnalysisProgress;
    const stages: readonly ProgressStage[] = ['injecting', 'extracting', 'evaluating', 'scoring'];

    return (
        stages.includes(message.stage) &&
        typeof message.percent === 'number' &&
        Number.isFinite(message.percent) &&
        message.percent >= 0 &&
        message.percent <= 100
    );
}

/**
 * Shape check for the extraction payload. Deliberately structural rather than
 * exhaustive: the extractor already sanitized every field, and the rules treat
 * missing sub-fields as "not observed" rather than trusting them.
 */
export function isAnalysisResult(value: unknown): value is AnalysisResult {
    if (!isExtensionMessage(value) || value.type !== 'ANALYSIS_RESULT') {
        return false;
    }

    const extraction = (value as AnalysisResult).extraction as unknown;

    if (!isRecord(extraction)) {
        return false;
    }

    return (
        typeof extraction.url === 'string' &&
        isRecord(extraction.meta) &&
        Array.isArray(extraction.headings) &&
        Array.isArray(extraction.links) &&
        Array.isArray(extraction.images) &&
        isRecord(extraction.content) &&
        isRecord(extraction.technical) &&
        isRecord(extraction.performance)
    );
}

export function isAnalysisError(value: unknown): value is AnalysisError {
    if (!isExtensionMessage(value) || value.type !== 'ANALYSIS_ERROR') {
        return false;
    }

    const message = value as AnalysisError;
    const codes: readonly AnalysisErrorCode[] = [
        'restricted_page',
        'no_active_tab',
        'injection_failed',
        'extraction_failed',
        'unknown',
    ];

    return codes.includes(message.code) && typeof message.message === 'string';
}

// ── constructors (keep the protocol field in one place) ─────────────────────

export function analyzeRequest(tabId: number): AnalyzeRequest {
    return { protocol: PROTOCOL_VERSION, type: 'ANALYZE_ACTIVE_TAB', tabId };
}

export function extractPageRequest(): ExtractPageRequest {
    return { protocol: PROTOCOL_VERSION, type: 'EXTRACT_PAGE' };
}

export function analysisProgress(stage: ProgressStage, percent: number): AnalysisProgress {
    return { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_PROGRESS', stage, percent };
}

export function analysisResult(extraction: PageExtraction): AnalysisResult {
    return { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_RESULT', extraction };
}

export function analysisError(code: AnalysisErrorCode, message: string): AnalysisError {
    return { protocol: PROTOCOL_VERSION, type: 'ANALYSIS_ERROR', code, message };
}
