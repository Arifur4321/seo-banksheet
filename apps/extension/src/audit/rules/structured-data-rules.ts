/**
 * Structured-data rules.
 *
 * The boundary here is narrower than it looks. This file can honestly report:
 * whether JSON-LD exists, whether it parses, whether `@context` and `@type` are
 * present, how many blocks there are, whether `@graph` is used, which types
 * repeat, which property names appear, and whether microdata or RDFa is present.
 *
 * It cannot report whether Google would grant a rich result. That depends on
 * per-type required-property tables that change without notice, on Google's own
 * parser, and on eligibility rules that are not published in full. Any tool
 * claiming otherwise is guessing. The last rule in this file says so explicitly
 * and points at the Rich Results Test, which is the only authority.
 */
import type { Evidence, StructuredDataRecord } from '@/audit/types/audit';
import type { PageExtraction } from '@/audit/types/extraction';
import type { Rule } from './registry';

const ev = (label: string, value: string): Evidence => ({ label, value });

const jsonLd = (page: PageExtraction): readonly StructuredDataRecord[] =>
    page.structuredData.filter((record) => record.format === 'json-ld');

/** schema.org, with or without a scheme or trailing slash, is the norm. */
function isSchemaOrgContext(value: string): boolean {
    return /^https?:\/\/schema\.org\/?$/i.test(value.trim()) || value.trim().toLowerCase() === 'schema.org';
}

export const structuredDataRules: readonly Rule[] = [
    {
        id: 'schema.jsonld.present',
        category: 'structured_data',
        severity: 'opportunity',
        title: 'JSON-LD structured data is present',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page);

            if (blocks.length === 0) {
                const otherFormats = page.structuredData.filter((record) => record.format !== 'json-ld');

                if (otherFormats.length > 0) {
                    return {
                        status: 'failed',
                        summary: 'No JSON-LD, but other structured data is present',
                        explanation:
                            'This page uses microdata or RDFa. Both are still understood, but JSON-LD is the format Google documents as preferred, and it is far easier to maintain because it sits in one block instead of being woven through the markup.',
                        recommendation: {
                            summary: 'Consider adding an equivalent JSON-LD block.',
                            reference: 'https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data',
                        },
                        evidence: otherFormats.map((record) => ev(record.format, record.types.join(', ') || '(untyped)')),
                        severity: 'opportunity',
                    };
                }

                return {
                    status: 'failed',
                    summary: 'No structured data found',
                    explanation:
                        'Structured data describes what a page is about in a machine-readable way. It is a prerequisite for rich results such as breadcrumbs, FAQ blocks and product cards — a prerequisite, not a guarantee.',
                    recommendation: {
                        summary: 'Add a JSON-LD block describing this page — Organization and WebSite are a sensible starting pair.',
                        reference: 'https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data',
                    },
                };
            }

            const allTypes = Array.from(new Set(blocks.flatMap((record) => record.types)));

            return {
                status: 'passed',
                summary: `${blocks.length} JSON-LD block(s) found`,
                explanation: 'The page carries machine-readable structured data.',
                evidence: [
                    ev('Blocks', String(blocks.length)),
                    ev('Types', allTypes.length > 0 ? allTypes.join(', ') : '(none declared)'),
                ],
            };
        },
    },
    {
        id: 'schema.jsonld.valid',
        category: 'structured_data',
        severity: 'critical',
        title: 'JSON-LD parses as valid JSON',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No JSON-LD to parse',
                    explanation: 'Covered by the structured-data discovery check.',
                };
            }

            const broken = blocks.filter((record) => !record.valid);

            if (broken.length > 0) {
                return {
                    status: 'failed',
                    summary: `${broken.length} JSON-LD block(s) contain invalid JSON`,
                    explanation:
                        'A block that does not parse is discarded entirely — not partially read. Everything it was meant to describe is invisible. The usual causes are a trailing comma, an unescaped quote inside a string, or a templating engine that emitted an empty value.',
                    recommendation: {
                        summary: 'Fix the JSON syntax. The parser error below points at the position.',
                        reference: 'https://search.google.com/test/rich-results',
                    },
                    evidence: broken.slice(0, 3).flatMap((record, index) => [
                        ev(`Block ${index + 1} error`, record.error ?? 'Invalid JSON'),
                        ev(`Block ${index + 1} start`, (record.raw ?? '').slice(0, 200) || '(empty)'),
                    ]),
                };
            }

            return {
                status: 'passed',
                summary: `All ${blocks.length} JSON-LD block(s) parse`,
                explanation: 'Every structured-data block is syntactically valid JSON.',
            };
        },
    },
    {
        id: 'schema.jsonld.context',
        category: 'structured_data',
        severity: 'critical',
        title: 'JSON-LD declares @context',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page).filter((record) => record.valid);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No parseable JSON-LD',
                    explanation: 'A block must parse before its @context can be read.',
                };
            }

            const missing = blocks.filter((record) => record.hasContext !== true);

            if (missing.length > 0) {
                return {
                    status: 'failed',
                    summary: `${missing.length} block(s) have no @context`,
                    explanation:
                        '@context is what turns arbitrary keys into schema.org terms. Without it the block is valid JSON that means nothing to a consumer, and it is ignored.',
                    recommendation: {
                        summary: 'Add "@context": "https://schema.org" at the top of each block.',
                    },
                    evidence: [ev('Blocks without @context', String(missing.length))],
                };
            }

            const nonSchemaOrg = blocks.filter(
                (record) => record.contextValue !== undefined && record.contextValue !== '(object)' && !isSchemaOrgContext(record.contextValue),
            );

            if (nonSchemaOrg.length > 0) {
                return {
                    status: 'failed',
                    summary: 'A block uses a vocabulary other than schema.org',
                    explanation:
                        'That is valid JSON-LD and may be exactly right for your use case, but search engines read schema.org. A different vocabulary will not produce search features.',
                    recommendation: { summary: 'Use https://schema.org unless you have a specific reason not to.' },
                    evidence: nonSchemaOrg.slice(0, 3).map((record, index) => ev(`Block ${index + 1}`, record.contextValue ?? '')),
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                summary: 'Every block declares a schema.org @context',
                explanation: 'The vocabulary is declared and is the one search engines read.',
                evidence: [ev('@context', blocks[0]?.contextValue ?? 'https://schema.org')],
            };
        },
    },
    {
        id: 'schema.jsonld.type',
        category: 'structured_data',
        severity: 'critical',
        title: 'JSON-LD declares @type',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page).filter((record) => record.valid);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No parseable JSON-LD',
                    explanation: 'A block must parse before its @type can be read.',
                };
            }

            const untyped = blocks.filter((record) => record.types.length === 0);

            if (untyped.length > 0) {
                return {
                    status: 'failed',
                    summary: `${untyped.length} block(s) declare no @type`,
                    explanation:
                        '@type is the entire point of the block: it says what kind of thing is being described. Without it there is nothing for a consumer to act on.',
                    recommendation: {
                        summary: 'Add an "@type" such as Organization, Article, Product or BreadcrumbList.',
                    },
                    evidence: [ev('Blocks without @type', String(untyped.length))],
                };
            }

            const allTypes = Array.from(new Set(blocks.flatMap((record) => record.types))).sort();

            return {
                status: 'passed',
                summary: `Types declared: ${allTypes.join(', ')}`,
                explanation: 'Every parseable block says what it describes.',
                evidence: allTypes.slice(0, 10).map((type, index) => ev(`Type ${index + 1}`, type)),
            };
        },
    },
    {
        id: 'schema.jsonld.blocks',
        category: 'structured_data',
        severity: 'informational',
        title: 'Number of JSON-LD blocks',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No JSON-LD blocks',
                    explanation: 'Covered by the discovery check.',
                };
            }

            if (blocks.length === 1) {
                return {
                    status: 'passed',
                    summary: 'One JSON-LD block',
                    explanation: 'A single block is the simplest thing to keep correct.',
                };
            }

            // Many blocks is legal and common (a theme adds one, a plugin adds
            // three). It is a maintenance observation, not a failure.
            if (blocks.length > 5) {
                return {
                    status: 'failed',
                    summary: `${blocks.length} separate JSON-LD blocks`,
                    explanation:
                        'Multiple blocks are valid and search engines merge them. A large number usually means several plugins are each emitting their own, which is how contradictory duplicates appear — two different Organization names, for instance.',
                    recommendation: {
                        summary: 'Consider consolidating into one block using @graph, and check for contradictions between them.',
                    },
                    evidence: blocks.slice(0, 6).map((record, index) => ev(`Block ${index + 1}`, record.types.join(', ') || '(untyped)')),
                    severity: 'opportunity',
                };
            }

            return {
                status: 'passed',
                severity: 'informational',
                summary: `${blocks.length} JSON-LD blocks`,
                explanation: 'Multiple blocks are valid; search engines read them together.',
                evidence: blocks.map((record, index) => ev(`Block ${index + 1}`, record.types.join(', ') || '(untyped)')),
            };
        },
    },
    {
        id: 'schema.jsonld.graph',
        category: 'structured_data',
        severity: 'informational',
        title: '@graph usage',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page).filter((record) => record.valid);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No parseable JSON-LD',
                    explanation: 'Nothing to inspect for @graph.',
                };
            }

            const withGraph = blocks.filter((record) => record.usesGraph === true);

            if (withGraph.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: '@graph is not used',
                    explanation:
                        '@graph groups several related entities into one block and lets them reference each other by @id. Not using it is perfectly fine, especially with a single entity.',
                };
            }

            const nodes = withGraph.reduce((total, record) => total + (record.nodeCount ?? 0), 0);

            return {
                status: 'passed',
                severity: 'informational',
                summary: `@graph used in ${withGraph.length} block(s), ${nodes} typed node(s)`,
                explanation:
                    '@graph is the tidy way to describe several linked entities — organisation, site, page, breadcrumb — in one block without repeating them.',
                evidence: withGraph.map((record, index) => ev(`Block ${index + 1}`, record.types.join(', ') || '(untyped)')),
            };
        },
    },
    {
        id: 'schema.duplicate-types',
        category: 'structured_data',
        severity: 'opportunity',
        title: 'No contradictory duplicate types',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page).filter((record) => record.valid);

            if (blocks.length < 2) {
                return {
                    status: 'not_applicable',
                    summary: 'Fewer than two JSON-LD blocks',
                    explanation: 'Duplicate detection compares types across separate blocks.',
                };
            }

            const seen = new Map<string, number>();

            for (const record of blocks) {
                // Count each type once per block, so a @graph listing three
                // Products does not read as a cross-block duplicate.
                for (const type of new Set(record.types)) {
                    seen.set(type, (seen.get(type) ?? 0) + 1);
                }
            }

            const duplicated = Array.from(seen.entries()).filter(([, count]) => count > 1);

            if (duplicated.length > 0) {
                return {
                    status: 'failed',
                    summary: `${duplicated.length} type(s) declared in more than one block`,
                    explanation:
                        'The same type described twice in separate blocks is where contradictions hide: two Organization entries with different names, two Article entries with different dates. Search engines pick one, and which one is not something you control.',
                    recommendation: {
                        summary: 'Check the duplicated entities agree, then merge them into a single block.',
                    },
                    evidence: duplicated.slice(0, 6).map(([type, count]) => ev(type, `declared in ${count} blocks`)),
                };
            }

            return {
                status: 'passed',
                summary: 'No type is declared in more than one block',
                explanation: 'Each structured-data type appears in exactly one place.',
            };
        },
    },
    {
        id: 'schema.properties',
        category: 'structured_data',
        severity: 'informational',
        title: 'Declared properties',
        evaluate: (page: PageExtraction) => {
            const blocks = jsonLd(page).filter((record) => record.valid && record.types.length > 0);

            if (blocks.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No typed JSON-LD to inspect',
                    explanation: 'Property observation needs at least one parseable, typed block.',
                };
            }

            const properties = Array.from(new Set(blocks.flatMap((record) => record.properties ?? []))).sort();

            if (properties.length === 0) {
                return {
                    status: 'failed',
                    summary: 'Typed blocks declare no properties',
                    explanation:
                        'A block with a @type and nothing else says only that something of that kind exists. It carries no information a consumer can use.',
                    recommendation: {
                        summary: 'Add the properties that describe the entity — name, url, description at minimum.',
                    },
                    severity: 'warning',
                };
            }

            // Deliberately an observation, not a verdict: which properties are
            // *required* varies by type and by consumer, and changes over time.
            return {
                status: 'passed',
                severity: 'informational',
                summary: `${properties.length} distinct propert${properties.length === 1 ? 'y' : 'ies'} declared`,
                explanation:
                    'These are the property names present, listed so you can compare them against what the type you are using actually needs. This extension does not decide which are required — that table is owned by each search engine and changes without notice.',
                evidence: [
                    ev('Types', Array.from(new Set(blocks.flatMap((record) => record.types))).join(', ')),
                    ev('Properties', properties.slice(0, 40).join(', ')),
                ],
            };
        },
    },
    {
        id: 'schema.microdata',
        category: 'structured_data',
        severity: 'informational',
        title: 'Microdata detection',
        evaluate: (page: PageExtraction) => {
            const microdata = page.structuredData.filter((record) => record.format === 'microdata');

            if (microdata.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No microdata found',
                    explanation: 'No element on the page carries itemscope with an itemtype.',
                };
            }

            const types = Array.from(new Set(microdata.flatMap((record) => record.types)));

            return {
                status: 'passed',
                severity: 'informational',
                summary: `Microdata present: ${types.join(', ')}`,
                explanation:
                    'Microdata is still read by search engines. It is harder to maintain than JSON-LD because it is spread through the markup, so a template change can silently break it.',
                evidence: types.slice(0, 10).map((type, index) => ev(`Type ${index + 1}`, type)),
            };
        },
    },
    {
        id: 'schema.rdfa',
        category: 'structured_data',
        severity: 'informational',
        title: 'RDFa detection',
        evaluate: (page: PageExtraction) => {
            const rdfa = page.structuredData.filter((record) => record.format === 'rdfa');

            if (rdfa.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No RDFa found',
                    explanation: 'No element on the page carries a typeof attribute.',
                };
            }

            const types = Array.from(new Set(rdfa.flatMap((record) => record.types)));

            return {
                status: 'passed',
                severity: 'informational',
                summary: `RDFa present: ${types.join(', ')}`,
                explanation:
                    'RDFa Lite is understood by search engines. Like microdata it lives in the markup, so it is easy to break during a redesign.',
                evidence: types.slice(0, 10).map((type, index) => ev(`Type ${index + 1}`, type)),
            };
        },
    },
    {
        id: 'schema.rich-results',
        category: 'structured_data',
        severity: 'informational',
        title: 'Rich result eligibility',
        evaluate: (page: PageExtraction) => {
            if (page.structuredData.length === 0) {
                return {
                    status: 'not_applicable',
                    summary: 'No structured data to validate',
                    explanation: 'There is nothing that could be eligible for a rich result.',
                };
            }

            return {
                status: 'not_checked',
                summary: 'Rich result eligibility — not checked',
                explanation:
                    'This extension checks that your structured data is well-formed. It does not and cannot decide whether Google would grant a rich result: that depends on per-type required-property tables that Google changes without notice, on Google’s own parser, and on eligibility criteria that are not fully published. Run the Rich Results Test for an authoritative answer — it is the only source that speaks for Google.',
                recommendation: {
                    summary: 'Validate with Google’s Rich Results Test before relying on a rich result.',
                    reference: 'https://search.google.com/test/rich-results',
                },
            };
        },
    },
];
