/**
 * About and privacy footer.
 *
 * Present on every screen, not tucked behind a link. The claims here are
 * enforced by tests and by a build-time check over the production bundle, not
 * merely asserted in prose — see `scripts/check-no-network.mjs`.
 */
interface AboutSectionProps {
    readonly appVersion: string;
    readonly rulesetVersion: string;
    readonly scoringVersion: string;
    readonly ruleCount: number;
}

export function AboutSection({
    appVersion,
    rulesetVersion,
    scoringVersion,
    ruleCount,
}: AboutSectionProps): React.JSX.Element {
    return (
        <footer className="footer">
            <h2>About and privacy</h2>
            <ul>
                <li>The page is read and scored on this machine. Nothing is uploaded, ever.</li>
                <li>No analytics, no telemetry, no advertising or tracking code is bundled.</li>
                <li>No account, no sign-in, and no page content written to disk.</li>
                <li>
                    Analysis runs only when you press Analyze — nothing is read when you merely open the panel or visit
                    a page.
                </li>
                <li>
                    Permissions requested: <code>activeTab</code>, <code>scripting</code>, <code>storage</code>,{' '}
                    <code>sidePanel</code>. No permanent access to any site.
                </li>
                <li>
                    Link status codes are never guessed. Checking them means requesting every destination, so they are
                    reported as “not checked” rather than “broken”.
                </li>
            </ul>
            <p style={{ margin: 0 }}>
                BankSheet SEO Analyzer {appVersion} · {ruleCount} checks · ruleset {rulesetVersion} · scoring{' '}
                {scoringVersion}
            </p>
        </footer>
    );
}
