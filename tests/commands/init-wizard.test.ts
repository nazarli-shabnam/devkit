import { spawnSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs-extra';
import * as yaml from 'js-yaml';
import prompts from 'prompts';
import { loadConfigOrPromptInit } from '../../src/core/config/loader';
import { runInit } from '../../src/commands/init';
import { DevEnvConfigSchema } from '../../src/types/config';
import { logger } from '../../src/utils/logger';

describe('init wizard (runInit)', () => {
  let tempDir: string;
  const originalCwd = process.cwd();
  const originalTTY = process.stdout.isTTY;
  const originalStdinTTY = process.stdin.isTTY;

  beforeEach(async () => {
    jest.spyOn(logger, 'info').mockImplementation();
    jest.spyOn(logger, 'output').mockImplementation();
    jest.spyOn(logger, 'warn').mockImplementation();
    jest.spyOn(logger, 'success').mockImplementation();
    jest.spyOn(logger, 'error').mockImplementation();
    jest.spyOn(logger, 'debug').mockImplementation();
    // Force interactive so runInit drives the wizard.
    process.stdout.isTTY = true;
    process.stdin.isTTY = true;
    tempDir = path.join(require('os').tmpdir(), `devkit-initw-${Date.now()}-${Math.floor(performance.now())}`);
    await fs.ensureDir(tempDir);
  });

  afterEach(async () => {
    process.stdout.isTTY = originalTTY;
    process.stdin.isTTY = originalStdinTTY;
    process.chdir(originalCwd);
    await fs.remove(tempDir).catch(() => {});
    jest.restoreAllMocks();
  });

  it('builds a valid .dev-env.yml from wizard answers (minimal flow)', async () => {
    // Order: name, version, addDeps?, addDb?, addService?, addEnv?, dockerEnabled?, write?
    prompts.inject(['my-app', '2.1.0', false, false, false, true, true, true]);

    await runInit(tempDir);

    const configPath = path.join(tempDir, '.dev-env.yml');
    expect(await fs.pathExists(configPath)).toBe(true);
    const parsed = DevEnvConfigSchema.parse(yaml.load(await fs.readFile(configPath, 'utf-8')));
    expect(parsed.name).toBe('my-app');
    expect(parsed.version).toBe('2.1.0');
    expect(parsed.env).toMatchObject({ NODE_ENV: 'development' });
    expect(parsed.docker?.enabled).toBe(true);
  });

  it('captures a service from wizard answers without writing inert options', async () => {
    prompts.inject([
      'svc-app', '1.0.0',
      false,                                  // addDeps?
      false,                                  // addDb?
      true,                                   // addService?
      'rabbitmq', '3.12', 5672, 15672,        // service: type, version, port, management port
      false,                                  // addService? (stop)
      false,                                  // addEnv?
      false,                                  // dockerEnabled?
      true, // write?
    ]);

    await runInit(tempDir);

    const text = await fs.readFile(path.join(tempDir, '.dev-env.yml'), 'utf-8');
    const parsed = DevEnvConfigSchema.parse(yaml.load(text));
    expect(parsed.services?.[0]).toMatchObject({ type: 'rabbitmq', port: 5672, management_port: 15672 });
    expect(text).not.toMatch(/^\s*host:/m);
  });

  it('captures a database from wizard answers without writing inert options', async () => {
    // db prompt sequence after type select: name, version, port, user, password (redis: no database name)
    prompts.inject([
      'db-app', '1.0.0',
      false,                             // addDeps?
      true, 'redis',                     // addDb? + type
      'cache', '7', 6379, '',           // db: name, version, port, password (redis has no user)
      false,                             // add migrations?
      false,                             // add seed?
      false,                             // addDb? (stop)
      false,                             // addService?
      false,                             // addEnv?
      false,                             // dockerEnabled?
      true, // write?
    ]);

    await runInit(tempDir);

    const configPath = path.join(tempDir, '.dev-env.yml');
    const text = await fs.readFile(configPath, 'utf-8');
    const parsed = DevEnvConfigSchema.parse(yaml.load(text));
    expect(parsed.databases?.[0]?.type).toBe('redis');
    // options envkit does not use are no longer written
    expect(text).not.toMatch(/^\s*host:/m);
    expect(text).not.toMatch(/^snapshot:/m);
    expect(text).not.toMatch(/connection_string|^\s*url:/m);
  });

  const minimal = ['review-app', '1.0.0', false, false, false, false, false];
  const redis = (password: string) => [
    'cache-app', '1.0.0', false, true, 'redis', 'cache', '7', 6379, password,
    false, false, false, false, false, true,
  ];

  it('returns 130 to the shell when standalone init is declined at review', async () => {
    const file = path.join(tempDir, '.dev-env.yml');
    await fs.writeFile(file, 'name: original\n');
    const cli = path.resolve(__dirname, '../../dist/cli/index.js');
    const script = `
      process.stdin.isTTY = process.stdout.isTTY = true;
      require(${JSON.stringify(require.resolve('prompts'))}).inject(${JSON.stringify([true, ...minimal, false])});
      process.argv = [process.execPath, ${JSON.stringify(cli)}, 'init'];
      require(process.argv[1]);
    `;
    const result = spawnSync(process.execPath, ['-e', script], { cwd: tempDir, encoding: 'utf8', timeout: 10000 });
    expect(result.status).toBe(130);
    expect(result.stdout + result.stderr).toContain('Cancelled');
    expect(await fs.readFile(file, 'utf8')).toBe('name: original\n');
  });

  it('stops before preview when overwrite is declined', async () => {
    const file = path.join(tempDir, '.dev-env.yml');
    await fs.writeFile(file, 'original');
    prompts.inject([false]);
    await runInit(tempDir);
    expect(logger.output).not.toHaveBeenCalled();
    expect(await fs.readFile(file, 'utf8')).toBe('original');
  });

  it('exits with 130 without writing when interrupted at review', async () => {
    jest.spyOn(process, 'exit').mockImplementation(() => { throw new Error('interrupted'); });
    prompts.inject([...minimal, new Error('aborted')]);
    await expect(runInit(tempDir)).rejects.toThrow('interrupted');
    expect(process.exit).toHaveBeenCalledWith(130);
    expect(await fs.readdir(tempDir)).toEqual([]);
  });

  it('writes nothing when review is declined', async () => {
    prompts.inject([...minimal, false]);
    await runInit(tempDir);
    expect(await fs.readdir(tempDir)).toEqual([]);
    expect(logger.success).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringContaining('envkit setup'));
  });

  it('preserves both files after overwrite permission if review is declined', async () => {
    const files = ['.dev-env.yml', '.env.example'];
    for (const file of files) await fs.writeFile(path.join(tempDir, file), 'keep\r\n');
    prompts.inject([true, ...redis('${DB_PASSWORD}'), false]);
    await runInit(tempDir);
    for (const file of files) expect(await fs.readFile(path.join(tempDir, file), 'utf8')).toBe('keep\r\n');
  });

  it('warns before writing and redacts only the preview', async () => {
    const file = path.join(tempDir, '.dev-env.yml');
    const secret = 'synthetic-test-password';
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {
      expect(fs.existsSync(file)).toBe(false);
    });
    prompts.inject([...redis(secret), true]);
    await runInit(tempDir);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Hardcoded secrets'));
    const preview = jest.mocked(logger.output).mock.calls[0][0];
    expect(preview).toContain('cache-app');
    expect(preview).toContain('[REDACTED]');
    for (const log of [logger.info, logger.output, logger.success, logger.warn]) {
      expect(JSON.stringify(jest.mocked(log).mock.calls)).not.toContain(secret);
    }
    const saved = DevEnvConfigSchema.parse(yaml.load(await fs.readFile(file, 'utf8')));
    expect(saved.databases?.[0].password).toBe(secret);
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('docker compose up -d --wait'));
  });

  it('keeps references visible and offers the example after confirmation', async () => {
    prompts.inject([...redis('${DB_PASSWORD}'), true, true]);
    await runInit(tempDir);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.output).toHaveBeenCalledWith(expect.stringContaining('${DB_PASSWORD}'));
    expect(await fs.readFile(path.join(tempDir, '.env.example'), 'utf8')).toContain('DB_PASSWORD=');
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/\.env[\s\S]*envkit generate[\s\S]*envkit setup/));
  });

  it.each(['literal${suffix', '$${ESCAPED}', '${}'])('warns for literal password %s before confirmation', async secret => {
    prompts.inject([...redis(secret), false]);
    await runInit(tempDir);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Hardcoded secrets'));
    expect(logger.output).not.toHaveBeenCalledWith(expect.stringContaining(secret));
    expect(await fs.readdir(tempDir)).toEqual([]);
  });

  it('does not flag a password composed of two environment references', async () => {
    const password = '${DB_PASSWORD}${DB_PASSWORD_SUFFIX}';
    prompts.inject([...redis(password), true, false]);
    await runInit(tempDir);
    expect(logger.warn).not.toHaveBeenCalled();
    const text = await fs.readFile(path.join(tempDir, '.dev-env.yml'), 'utf8');
    expect(text).toContain(password);
  });

  it('stops implicit init without loading a missing file when review is declined', async () => {
    jest.spyOn(process, 'exit').mockImplementation(() => { throw new Error('cancelled'); });
    prompts.inject(['y', ...minimal, false]);
    await expect(loadConfigOrPromptInit(tempDir)).rejects.toThrow('cancelled');
    expect(process.exit).toHaveBeenCalledWith(130);
    expect(await fs.readdir(tempDir)).toEqual([]);
  });

  it('omits Docker steps when disabled', async () => {
    prompts.inject([...minimal, true]);
    await runInit(tempDir);
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('envkit setup'));
    expect(JSON.stringify(jest.mocked(logger.info).mock.calls)).not.toMatch(/envkit generate|docker compose/);
  });
});
