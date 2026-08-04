/**
 * The raw, structured snapshot the injected extractor returns.
 *
 * This crosses the content-script → side-panel boundary, so it is plain,
 * serializable data only: no DOM nodes, no functions, no HTML strings that
 * could later be injected somewhere. Rules consume this, never the live DOM.
 */
import type { ImageRecord, LinkRecord, PerformanceObservation, StructuredDataRecord } from './audit';

export interface HeadingRecord {
    readonly level: 1 | 2 | 3 | 4 | 5 | 6;
    readonly text: string;
    readonly empty: boolean;
}

export interface MetaSnapshot {
    readonly title: string | null;
    readonly titleCount: number;
    readonly description: string | null;
    readonly descriptionCount: number;
    readonly canonical: string | null;
    readonly canonicalResolved: string | null;
    readonly canonicalCount: number;
    readonly robots: string | null;
    readonly charset: string | null;
    readonly viewport: string | null;
    readonly lang: string | null;
    readonly favicon: string | null;
    readonly baseHref: string | null;
    readonly generator: string | null;
    readonly refresh: string | null;
    readonly hreflang: readonly { readonly lang: string; readonly href: string }[];
    readonly prev: string | null;
    readonly next: string | null;
}

export interface SocialSnapshot {
    readonly og: Readonly<Record<string, string>>;
    readonly twitter: Readonly<Record<string, string>>;
}

export interface ContentSnapshot {
    readonly wordCount: number;
    readonly paragraphCount: number;
    readonly sentenceCount: number;
    readonly syllableCount: number;
    readonly textSample: string;
    readonly topTerms: readonly { readonly term: string; readonly count: number }[];
}

export interface TechnicalSnapshot {
    readonly url: string;
    readonly origin: string;
    readonly protocol: string;
    readonly duplicateIds: readonly string[];
    readonly forms: number;
    readonly mixedContent: readonly string[];
    readonly robotsTxtUrl: string;
    readonly sitemapHints: readonly string[];
}

export interface PageExtraction {
    readonly url: string;
    readonly title: string;
    readonly meta: MetaSnapshot;
    readonly headings: readonly HeadingRecord[];
    readonly content: ContentSnapshot;
    readonly images: readonly ImageRecord[];
    readonly links: readonly LinkRecord[];
    readonly social: SocialSnapshot;
    readonly structuredData: readonly StructuredDataRecord[];
    readonly technical: TechnicalSnapshot;
    readonly performance: PerformanceObservation;
}
