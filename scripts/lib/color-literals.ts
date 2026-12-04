import ts from 'typescript';

// v2.0 M5-6b (decision 12 of the M5 plan): hex colors belong in src/design. Anywhere else in src, a hex color needs the marker
// comment `palette-ok: <reason>` on its line, or in a comment on the line above that holds no color itself, so `grep palette-ok`
// audits every exception. Comments are not scanned (issue numbers such as #780 look like colors). Only hex is matched; rgb(),
// hsl() and named colors are left to review.

export interface ColorFinding { line: number; literal: string }

const HEX = /(?<![\w&#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
// A reason is required: something other than space or the end of the comment.
const MARKER = /palette-ok:(?!\s*(?:\*\/|$))\s*\S/;

interface Hit { offset: number; literal: string }

function hitsIn(text: string, start: number): Hit[] {
  return [...text.matchAll(HEX)].map((m) => ({ offset: start + m.index, literal: m[0] }));
}

/** In TypeScript a color can only sit in text: strings, template parts, JSX text and regular expressions. Comments never are. */
function scriptHits(file: string, source: string): Hit[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) hits.push(...hitsIn(source.slice(node.pos, node.end), node.pos));
    else if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isRegularExpressionLiteral(node)) {
      const start = node.getStart(tree);
      hits.push(...hitsIn(source.slice(start, node.end), start));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

function cssHits(source: string): Hit[] {
  // Blank the comments but keep every offset, so line numbers still match.
  return hitsIn(source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')), 0);
}

/** The hex colors in one file that no marker allows, in source order. */
export function unmarkedColors(file: string, source: string): ColorFinding[] {
  const hits = file.endsWith('.css') ? cssHits(source) : scriptHits(file, source);
  const lines = source.split('\n');
  const starts: number[] = [0];
  for (let i = 0; i < source.length; i += 1) if (source[i] === '\n') starts.push(i + 1);
  const found = hits.map((hit) => {
    let index = starts.length - 1;
    while (starts[index] > hit.offset) index -= 1;
    return { line: index + 1, literal: hit.literal };
  });
  const colored = new Set(found.map((f) => f.line));
  const marked = (line: number) => MARKER.test(lines[line - 1] ?? '');
  return found.filter((f) => !marked(f.line) && !(marked(f.line - 1) && !colored.has(f.line - 1)));
}
