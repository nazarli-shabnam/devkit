import { spawnSync } from 'child_process';
import * as fs from 'fs-extra';
import * as os from 'os';
import * as path from 'path';
import { stripVTControlCharacters } from 'util';

const cli = path.resolve(__dirname, '../../dist/cli/index.js');

describe('share import input errors', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'devkit-share-input-'));
    fs.writeFileSync(path.join(root, '.dev-env.yml'), 'name: original\n');
  });

  afterEach(() => fs.removeSync(root));

  const checkError = (input: string, message: string) => {
    const result = spawnSync(process.execPath, [cli, 'share', 'import', input], {
      cwd: root,
      encoding: 'utf-8',
    });

    expect(result.status).toBe(1);
    expect(stripVTControlCharacters(result.stderr).trim()).toBe(`Error: ${message}`);
    expect(result.stdout.trim()).toBe('');
    expect(fs.readFileSync(path.join(root, '.dev-env.yml'), 'utf-8')).toBe('name: original\n');
  };

  it.each(['', '# only a comment\n', 'null\n'])('gives one clear error for empty input %j', (content) => {
    fs.writeFileSync(path.join(root, 'shared.yml'), content);
    checkError('shared.yml', 'shared.yml is empty. Add at least a name (name: my-project).');
  });

  it.each([
    ['- name: example\n', 'list'],
    ['example\n', 'single value'],
  ])('rejects a non-mapping root: %s', (content, kind) => {
    fs.writeFileSync(path.join(root, 'shared.yml'), content);
    checkError(
      'shared.yml',
      `shared.yml must be a mapping of settings (name: ..., dependencies: ...), not a ${kind}.`
    );
  });

  it('rejects a directory with one clear error', () => {
    fs.ensureDirSync(path.join(root, 'shared'));
    checkError('shared', 'shared is a directory. Specify a configuration file instead.');
  });
});
