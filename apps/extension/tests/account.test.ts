import { describe, expect, it } from 'vitest';
import { buildUploadPayload, FORBIDDEN_UPLOAD_FIELDS } from '@/account/payload';
import { challengeFor, createPkcePair, generateState, generateVerifier } from '@/account/pkce';
import { API_BASE, API_ORIGIN, HOST_PERMISSION, OAUTH_AUTHORIZE_URL, SCOPES } from '@/account/config';
import { auditFixture } from './fixtures/load';

/** Every key appearing anywhere in a nested structure. */
function allKeys(value: unknown, into: Set<string> = new Set()): Set<string> {
    if (Array.isArray(value)) {
        value.forEach((entry) => allKeys(entry, into));
    } else if (typeof value === 'object' && value !== null) {
        for (const [key, nested] of Object.entries(value)) {
            into.add(key);
            allKeys(nested, into);
        }
    }

    return into;
}

/** Every string value appearing anywhere in a nested structure. */
function allStrings(value: unknown, into: string[] = []): string[] {
    if (typeof value === 'string') {
        into.push(value);
    } else if (Array.isArray(value)) {
        value.forEach((entry) => allStrings(entry, into));
    } else if (typeof value === 'object' && value !== null) {
        Object.values(value).forEach((entry) => allStrings(entry, into));
    }

    return into;
}

describe('PKCE', () => {
    it('matches the RFC 7636 worked example', async () => {
        await expect(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe(
            'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        );
    });

    it('generates a verifier inside the permitted length and alphabet', () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const verifier = generateVerifier();

            expect(verifier).toHaveLength(64);
            expect(verifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
        }
    });

    it('never repeats a verifier or a state value', () => {
        const verifiers = new Set(Array.from({ length: 200 }, () => generateVerifier()));
        const states = new Set(Array.from({ length: 200 }, () => generateState()));

        expect(verifiers.size).toBe(200);
        expect(states.size).toBe(200);
    });

    it('produces a challenge that is base64url with no padding', async () => {
        const { challenge } = await createPkcePair();

        expect(challenge).toMatch(/^[A-Za-z0-9\-_]{43}$/);
        expect(challenge).not.toContain('=');
        expect(challenge).not.toContain('+');
        expect(challenge).not.toContain('/');
    });

    it('binds a challenge to exactly one verifier', async () => {
        const first = await createPkcePair();
        const second = await createPkcePair();

        expect(await challengeFor(first.verifier)).toBe(first.challenge);
        expect(await challengeFor(second.verifier)).not.toBe(first.challenge);
    });
});

describe('the network configuration', () => {
    it('points at exactly one origin', () => {
        expect(API_ORIGIN).toBe('https://seo.banksheet.pro');
        expect(API_BASE.startsWith(`${API_ORIGIN}/`)).toBe(true);
        expect(OAUTH_AUTHORIZE_URL.startsWith(`${API_ORIGIN}/`)).toBe(true);
        expect(HOST_PERMISSION).toBe(`${API_ORIGIN}/*`);
    });

    it('requests no scope beyond what the features need', () => {
        expect([...SCOPES]).toEqual(['profile.read', 'audits.read', 'audits.write']);
    });

    it('uses https, never plain http', () => {
        for (const value of [API_ORIGIN, API_BASE, OAUTH_AUTHORIZE_URL, HOST_PERMISSION]) {
            expect(value.startsWith('https://')).toBe(true);
        }
    });
});

describe('the upload payload carries no page content', () => {
    // The malicious fixture is the right input here: its title, anchors and alt
    // text are all hostile strings, so anything that leaked would be obvious.
    const audit = auditFixture('malicious');
    const payload = buildUploadPayload(audit);

    it('contains scores, counts and rule outcomes', () => {
        expect(payload.score.overall).toBe(audit.score.overall);
        expect(payload.score.total_rules).toBe(audit.findings.length);
        expect(payload.rules).toHaveLength(audit.findings.length);
        expect(payload.rules[0]).toEqual({
            id: audit.findings[0]?.ruleId,
            category: audit.findings[0]?.category,
            severity: audit.findings[0]?.severity,
            status: audit.findings[0]?.status,
        });
    });

    it.each(FORBIDDEN_UPLOAD_FIELDS)('has no "%s" field at any depth', (field) => {
        expect(allKeys(payload).has(field)).toBe(false);
    });

    it('does not carry the page title, even though the audit has it', () => {
        expect(audit.page.title).toContain('onerror=alert(1)');

        const strings = allStrings(payload).join(' ');
        expect(strings).not.toContain('onerror=alert(1)');
        expect(strings).not.toContain('<img src=x');
    });

    it('carries no evidence, explanation or recommendation text', () => {
        const strings = allStrings(payload).join(' ');

        for (const finding of audit.findings) {
            expect(strings).not.toContain(finding.explanation);

            if (finding.recommendation) {
                expect(strings).not.toContain(finding.recommendation.summary);
            }

            for (const item of finding.evidence) {
                // Evidence that is itself part of the page URL is excluded: the
                // URL is uploaded deliberately, so matching on it would be
                // testing the wrong thing.
                if (item.value.length > 12 && !payload.url.includes(item.value)) {
                    expect(strings, `${finding.ruleId}: ${item.label}`).not.toContain(item.value);
                }
            }
        }
    });

    it('carries no category summary prose', () => {
        const strings = allStrings(payload).join(' ');

        for (const category of audit.score.categories) {
            expect(strings).not.toContain(category.summary);
        }
    });

    it('carries the URL, because a saved audit is meaningless without it', () => {
        expect(payload.url).toBe(audit.page.url);
    });

    it('uses snake_case keys matching the server allow-list exactly', () => {
        expect(Object.keys(payload).sort()).toEqual([
            'analyzed_at',
            'rules',
            'ruleset_version',
            'schema_version',
            'score',
            'scoring_version',
            'url',
        ]);
        expect(Object.keys(payload.score).sort()).toEqual([
            'categories',
            'counts',
            'overall',
            'status_counts',
            'total_rules',
        ]);
        expect(Object.keys(payload.score.categories[0] ?? {}).sort()).toEqual([
            'applicable',
            'category',
            'evaluated',
            'failed',
            'not_applicable',
            'not_checked',
            'passed',
            'score',
            'weight',
        ]);
    });

    it('is stable for the same audit', () => {
        expect(JSON.stringify(buildUploadPayload(audit))).toBe(JSON.stringify(payload));
    });

    it('stays small — it is a measurement, not a document', () => {
        // A payload that grew past a few tens of kilobytes would mean content
        // had crept in. 92 rules of ids and statuses is a few KB.
        expect(JSON.stringify(payload).length).toBeLessThan(30_000);
    });

    it('produces the same shape for a well-optimized page', () => {
        const clean = buildUploadPayload(auditFixture('well-optimized'));

        for (const field of FORBIDDEN_UPLOAD_FIELDS) {
            expect(allKeys(clean).has(field), field).toBe(false);
        }
    });
});
