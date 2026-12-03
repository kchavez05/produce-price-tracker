import { expect, test } from './support/fixtures';
import { collectControls, record } from './support/audit';
import { controlBoundaryFindings } from './support/audit-rules';

// v2.0 M5-1b audit harness, part 2c (advisory, also since M5-6c): non-text contrast (WCAG 1.4.11, M5 plan decision 6) on the design guide, from computed
// styles, in both themes. The Tier 1 token test checks the token pairs; this checks what the browser renders. A control with a visible
// text label is reported under its own rule (boundary-low-contrast-labelled): WCAG accepts the label as the identifier, so it is
// informational. Controls without a label (inputs, checkboxes, switches, icon buttons) with a boundary under 3:1 are the real findings.
// Needs a build with E2E_DESIGN_GUIDE=1. Chromium only: computed colors are the same in every engine.

test.describe('audit contrast: /design', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'computed colors are engine independent; one engine is enough');
  for (const scheme of ['light', 'dark'] as const) {
    test(`controls in the ${scheme} theme`, async ({ page, problems }, testInfo) => {
      void problems;
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/design');
      await expect(page.getByRole('heading', { level: 1, name: 'Design System' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-ds', '');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const controls = await collectControls(page, ['footer']);
      expect(controls.length).toBeGreaterThan(5);
      record(testInfo, '/design', scheme, 'non-text-contrast', controlBoundaryFindings(controls));
    });
  }
});
