# Redesign test notes

## P3-01 · Foundation

Source review only. The owner will run tests later. Paths below are relative to `apps/web/tests/`.

### Root metadata

Only the root metadata assertions in `landing-page-seo.test.ts` changed. They now require the exact default title, child template and description, with matching OpenGraph and Twitter titles and descriptions.

- Title — “DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.”
- Description — “Control who can dispatch autonomous AI coding agents, what code they can touch and what they can spend.”
- The title matches the home page. The root template remains `%s | DevOrbyx` for child segments. Keep the single main landmark, robots, keywords under test, share card shape and `/images/hero-beams.jpg` social asset.
- Check rendered titles when migrating child pages. Pricing, profile, Developers and several workspace routes already include DevOrbyx in their own titles and can repeat the brand under the template. Claim tracking still uses DevOrbit. The root test checks exported metadata only.

### Fonts, tokens and controls

- The unused `Instrument_Serif` mock in `landing-page-seo.test.ts` remains outside the root assertions. The app loads only Geist Sans and Mono. The temporary `font-serif` alias and paired italic override keep nine landing files in Sans until their markup changes. Under `src/components/landing/` these are `hero.tsx`, `nav.tsx`, `footer.tsx`, `core-mechanics.tsx`, `faq-section.tsx`, `final-cta-section.tsx`, `governance-loop.tsx`, `policy-showcase.tsx` and `social-proof.tsx`.
- `landing-rhythm.test.ts` still checks the eyebrow and lede scale names. They alias meta and body. Keep the existing base hex pairs for `admin-contrast.test.ts`, `chat-contrast.test.ts`, `repo-connect-contrast.test.ts` and `run-review-contrast.test.ts`. `ui-contrast.test.ts` checks neutral accent utilities and primary foreground separately. Its button edge checks need attention when primitives migrate to hairlines. Verify essential control cues separately from decorative dividers.
- `marketing-chrome.test.tsx` expects two “Switch to dark mode” buttons for a guest. `repo-connect-ui.test.ts` expects `theme-toggle-button`. The toggle keeps its labels and forwards button attributes. Check theme persistence, keyboard focus and stable icon placement in both themes. Inspect the static background on `/invites/[token]` and `/dashboard/new` when their surrounding overlays are migrated.

### Deferred to P3-02

Leave Watch and artwork assertions in place until the hero changes. Update `hero-backdrop.test.ts`, `landing-redesign.test.ts` and the home section of `landing-page-seo.test.ts` together. Check Watch → `#how-it-works`, Developers → `/developers/api`, the Run Track in place of the on-page beam, and separate social preview coverage. Preserve the H1, visible content, focus and reduced motion. Revisit the navigation, footer and motion expectations in `marketing-chrome.test.tsx` and configured documentation destinations in `docs-cross-linking.test.ts` when unifying public chrome.
