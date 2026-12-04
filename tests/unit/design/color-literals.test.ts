import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { unmarkedColors } from '../../../scripts/lib/color-literals';

const literals = (file: string, source: string) => unmarkedColors(file, source).map((f) => `${f.line} ${f.literal}`);

describe('hex colors in TypeScript (M5-6b)', () => {
  it('finds colors in strings, JSX attributes, templates and JSX text, with their lines', () => {
    const source = [
      "const a = '#fff';",
      'const b = <path fill="#4285F4" />;',
      'const c = `',
      '  .x { color: #1e293b; border: 1px solid #CBD5E1; }',
      '`;',
      "const d = `${a} #abcd ${b} #11223344`;",
      'const e = <p>#0a0</p>;',
      'const f = `#789 ${a}`;',
    ].join('\n');
    expect(literals('a.tsx', source)).toEqual(['1 #fff', '2 #4285F4', '4 #1e293b', '4 #CBD5E1', '6 #abcd', '6 #11223344', '7 #0a0', '8 #789']);
  });

  it('ignores comments, including JSX comments and issue numbers', () => {
    const source = [
      '// the refetch (#808)',
      '/* flight (#780),',
      '   #fff */',
      'const a = 1; // #851',
      'const b = (',
      '  <div /* #123 */>',
      '    {/* the row wraps (#871) */}',
      "    {'x'} // not a comment in JSX, but no color either",
      '  </div>',
      ');',
    ].join('\n');
    expect(literals('a.tsx', source)).toEqual([]);
  });

  it('is not fooled by comment-like text inside strings', () => {
    expect(literals('a.ts', "const a = 'https://x.test'; const b = '#fff';\nconst c = 'image/*'; const d = '#000';")).toEqual(['1 #fff', '2 #000']);
  });

  it('ignores private fields, entities, fragments and words that only start like a color', () => {
    const source = "class A { #add = 1; }\nconst a = ['&#123;', 'page#abc', '#faq', '#swagger-ui', '#12345', '#abc-def', 'Order ##123'];";
    expect(literals('a.ts', source)).toEqual([]);
  });
});

describe('hex colors in CSS (M5-6b)', () => {
  it('finds values and ignores comments, keeping line numbers', () => {
    const source = '/* print (#780)\n   #abc */\nbody { color: #000000 !important; }\n.a { --x: #16724e }';
    expect(literals('a.css', source)).toEqual(['3 #000000', '4 #16724e']);
  });
});

describe('the palette-ok marker', () => {
  it('allows a literal on its own line or the line below a marker comment', () => {
    const source = [
      "const a = '#fff'; // palette-ok: paper is white",
      '// palette-ok: Google logo',
      "const b = ['#4285F4', '#34A853'];",
    ].join('\n');
    expect(literals('a.ts', source)).toEqual([]);
    expect(literals('a.css', '/* palette-ok: print */\nbody { color: #000; }\np { color: #111; /* palette-ok: print */ }')).toEqual([]);
  });

  it('needs a reason', () => {
    expect(literals('a.ts', "const a = '#fff'; // palette-ok:")).toEqual(['1 #fff']);
    expect(literals('a.css', 'p { color: #fff; /* palette-ok:   */ }')).toEqual(['1 #fff']);
    expect(literals('a.tsx', 'const a = (\n  <p>\n    {/* palette-ok: */}\n    {"#fff"}\n  </p>\n);')).toEqual(['4 #fff']);
  });

  it('does not carry a trailing marker down to the next literal', () => {
    expect(literals('a.ts', "const a = '#fff'; // palette-ok: print\nconst b = '#000';")).toEqual(['2 #000']);
  });

  it('does not reach two lines down', () => {
    expect(literals('a.ts', "// palette-ok: print\n\nconst a = '#fff';")).toEqual(['3 #fff']);
  });
});

describe('the source tree (M5-6b)', () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (/\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
    }
    return out;
  }
  it('has no unmarked hex color outside src/design', () => {
    const found = walk(resolve(process.cwd(), 'src'))
      .map((file) => relative(process.cwd(), file).split('\\').join('/'))
      .filter((file) => !file.startsWith('src/design/'))
      .flatMap((file) => unmarkedColors(file, readFileSync(file, 'utf8')).map((f) => `${file}:${f.line} ${f.literal}`));
    expect(found).toEqual([]);
  });
});

describe('npm run design:palette with hex colors (M5-6b)', () => {
  const repo = process.cwd();
  function check(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'palette-hex-'));
    try {
      for (const [file, source] of Object.entries(files)) {
        mkdirSync(join(dir, 'src', file, '..'), { recursive: true });
        writeFileSync(join(dir, 'src', file), source);
      }
      return spawnSync(join(repo, 'node_modules/.bin/tsx'), [join(repo, 'scripts/check-palette-ratchet.ts')], { cwd: dir, encoding: 'utf8' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('passes marked colors, the design folder and test files', () => {
    const run = check({
      'a.ts': "const a = '#fff'; // palette-ok: print",
      'design/tokens.ts': "export const ink = '#112233';",
      'design/tokens.css': ':root { --ink: #112233; }',
      'x.test.ts': "const a = '#fff';",
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it('fails on an unmarked color and names the file, line, color and marker', () => {
    const run = check({ 'deep/bad.css': '.a {\n  color: #abcdef;\n}', 'designer/bad.ts': "const a = '#123456';" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('src/deep/bad.css:2 #abcdef');
    expect(run.stderr).toContain('src/designer/bad.ts:1 #123456');
    expect(run.stderr).toContain('palette-ok: <reason>');
  });

  it('reports raw palette classes and hex colors in the same run', () => {
    const run = check({ 'a.tsx': '<p className="text-emerald-600" style={{ color: "#fff" }} />' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('src/a.tsx: 1');
    expect(run.stderr).toContain('src/a.tsx:1 #fff');
  });
});
