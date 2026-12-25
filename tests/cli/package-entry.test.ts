import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const projectRoot = path.resolve(__dirname, '../..');
const distDir = path.join(projectRoot, 'dist');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

describe('package entry and published source maps (#160)', () => {
  it('require(".") does not execute the CLI or exit the host process', () => {
    const result = spawnSync(process.execPath, ['-e', "require('.'); console.log('AFTER')"], {
      cwd: projectRoot,
      encoding: 'utf-8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('AFTER');
    expect(result.stderr).toBe('');
  });

  it('dist/ has no dangling source-map or declaration-map references outside shipped files', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')) as {
      files?: string[];
    };
    const shippedRoots = new Set(
      (pkg.files ?? []).map((entry) => entry.replace(/\/+$/, '')),
    );

    const files = walkFiles(distDir);
    const dangling: string[] = [];

    for (const file of files) {
      if (file.endsWith('.map')) {
        const map = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
          sourceRoot?: string;
          sources?: string[];
          sourcesContent?: Array<string | null>;
        };
        const sources = map.sources ?? [];
        const hasInline =
          Array.isArray(map.sourcesContent) &&
          map.sourcesContent.length === sources.length &&
          map.sourcesContent.every((c) => typeof c === 'string');

        if (!hasInline) {
          const baseDir = map.sourceRoot
            ? path.resolve(path.dirname(file), map.sourceRoot)
            : path.dirname(file);

          for (const source of sources) {
            const resolved = path.resolve(baseDir, source);
            const rel = path.relative(projectRoot, resolved).replace(/\\/g, '/');
            const topDir = rel.split('/')[0] ?? '';
            const isShipped = shippedRoots.has(topDir) || shippedRoots.has(rel);
            if (!isShipped || !fs.existsSync(resolved)) {
              dangling.push(`${path.relative(projectRoot, file)} -> ${source}`);
            }
          }
        }
      }
    }

    expect(dangling).toEqual([]);
  });
});
