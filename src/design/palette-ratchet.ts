// Guard for raw Tailwind palette utilities. New code uses semantic tokens (`bg-surface`, `text-muted`). From v2.0 M1 to M4 this
// was a ratchet whose per-file counts could only fall; M4-10b brought them to zero, so any raw palette class now fails.

const PALETTES = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PROPERTIES = 'bg|text|border|ring|from|to|via|fill|stroke|divide|outline|decoration|accent|caret|placeholder|shadow';
export const RAW_PALETTE_CLASS = new RegExp(`(?<![\\w-])(?:[a-z0-9\\[\\]:&>_-]+:)*(?:${PROPERTIES})-(?:${PALETTES})-(?:50|[1-9]00|950)(?:/\\d+)?(?![\\w-])`, 'g');

export type PaletteCounts = Record<string, number>;

export function countRawPaletteClasses(source: string): number {
  return source.match(RAW_PALETTE_CLASS)?.length ?? 0;
}

/** The files (path to source) that use any raw palette class, with their counts. Since M4-10b the allowed count is zero. */
export function filesWithRawPalette(sources: Record<string, string>): PaletteCounts {
  const found: PaletteCounts = {};
  for (const [file, source] of Object.entries(sources)) {
    const count = countRawPaletteClasses(source);
    if (count > 0) found[file] = count;
  }
  return found;
}
