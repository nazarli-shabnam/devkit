import * as path from 'path';
import * as fs from 'fs-extra';
import * as yaml from 'js-yaml';
import prompts from 'prompts';
import { checkConfigWarnings } from '../core/config/validator';
import { fileExists, readJson, writeFile } from '../utils/file-ops';
import { logger } from '../utils/logger';
import { exitOnCancel, isInteractive as terminalAvailable } from '../utils/prompt';
import {
  DevEnvConfig,
  DevEnvConfigSchema,
  type Dependency,
  type Database,
  type Service,
} from '../types/config';

const DEPENDENCY_TYPES = ['npm', 'yarn', 'pnpm', 'pip', 'pipenv', 'poetry', 'cargo', 'go', 'custom'] as const;
const DATABASE_TYPES = ['postgresql', 'mysql', 'mariadb', 'mongodb', 'redis', 'sqlite'] as const;

const DEFAULT_DEPENDENCY_COMMANDS: Record<string, string> = {
  npm: 'npm install',
  yarn: 'yarn install',
  pnpm: 'pnpm install',
  pip: 'pip install -r requirements.txt',
  pipenv: 'pipenv install',
  poetry: 'poetry install',
  cargo: 'cargo build',
  go: 'go mod download',
  custom: '',
};

export function isInteractive(): boolean {
  return terminalAvailable();
}

interface DatabaseDefaults {
  version?: string;
  port?: number;
  /** Whether the database has a user name / a password / a database name (sqlite: a file instead). */
  user: boolean;
  password: boolean;
  database: boolean;
}

/** Sensible wizard defaults per database type; images are `type:version`, so versions must exist for that image. */
export const DATABASE_DEFAULTS: Record<Database['type'], DatabaseDefaults> = {
  postgresql: { version: '16', port: 5432, user: true, password: true, database: true },
  mysql: { version: '8', port: 3306, user: true, password: true, database: true },
  mariadb: { version: '11', port: 3306, user: true, password: true, database: true },
  mongodb: { version: '7', port: 27017, user: true, password: true, database: true },
  redis: { version: '7', port: 6379, user: false, password: true, database: false },
  sqlite: { user: false, password: false, database: false },
};

/** Only ask what applies to this database type, with defaults that are valid for it. */
export function databasePrompts(type: Database['type']): prompts.PromptObject[] {
  const d = DATABASE_DEFAULTS[type];
  const list: prompts.PromptObject[] = [
    { type: 'text', name: 'name', message: 'Name for this database (optional)', initial: 'db' },
  ];
  if (d.version) {
    list.push({ type: 'text', name: 'version', message: `Version (e.g. ${d.version})`, initial: d.version });
  }
  if (d.port !== undefined) {
    list.push({ type: 'number', name: 'port', message: 'Port', initial: d.port });
  }
  if (d.user) {
    list.push({ type: 'text', name: 'user', message: 'User (use ${DB_USER} for .env)', initial: '${DB_USER}' });
  }
  if (d.password) {
    list.push({ type: 'password', name: 'password', message: 'Password (Enter for ${DB_PASSWORD} from .env)', initial: '${DB_PASSWORD}' });
  }
  if (d.database) {
    list.push({ type: 'text', name: 'database', message: 'Database name', initial: 'myapp' });
  }
  if (type === 'sqlite') {
    list.push({ type: 'text', name: 'database', message: 'Database file path', initial: './dev.sqlite3' });
  }
  return list;
}

interface ServiceDefaults {
  version?: string;
  port?: number;
  managementPort?: number;
}

/** Defaults for well-known services; anything else starts with no pre-filled version or port. */
export const SERVICE_DEFAULTS: Record<string, ServiceDefaults> = {
  rabbitmq: { version: '3.12', port: 5672, managementPort: 15672 },
  redis: { version: '7', port: 6379 },
  memcached: { version: '1.6', port: 11211 },
};

export function servicePrompts(defaults: ServiceDefaults): prompts.PromptObject[] {
  const list: prompts.PromptObject[] = [
    { type: 'text', name: 'version', message: 'Version', initial: defaults.version },
    { type: 'number', name: 'port', message: 'Port', initial: defaults.port },
  ];
  if (defaults.managementPort !== undefined) {
    list.push({
      type: 'number',
      name: 'management_port',
      message: 'Management port (optional, 0 to skip)',
      initial: defaults.managementPort,
    });
  }
  return list;
}

export async function getDefaultProjectName(projectRoot: string): Promise<string> {
  const pkgPath = path.join(projectRoot, 'package.json');
  if (await fileExists(pkgPath)) {
    try {
      const pkg = await readJson<{ name?: string }>(pkgPath);
      if (pkg?.name && typeof pkg.name === 'string') {
        return pkg.name.trim() || path.basename(projectRoot);
      }
    } catch {
      // ignore
    }
  }
  return path.basename(projectRoot) || 'my-project';
}

async function runWizard(projectRoot: string): Promise<DevEnvConfig> {
  const defaultName = await getDefaultProjectName(projectRoot);

  const basic = await prompts(
    [
      {
        type: 'text',
        name: 'name',
        message: 'Config name (used in messages like "Setup complete for …")',
        initial: defaultName,
        validate: (v) => (v?.trim() ? true : 'Name is required'),
      },
      {
        type: 'text',
        name: 'version',
        message: 'Version (optional)',
        initial: '1.0.0',
      },
    ],
    { onCancel: exitOnCancel }
  );

  const addDeps = await prompts(
    {
      type: 'confirm',
      name: 'value',
      message: 'Add dependencies? (optional)',
      initial: true,
    },
    { onCancel: exitOnCancel }
  );

  const dependencies: Dependency[] = [];
  if (addDeps.value) {
    const depTypes = await prompts(
      {
        type: 'multiselect',
        name: 'types',
        message: 'Choose dependency type(s)',
        choices: DEPENDENCY_TYPES.map((t) => ({ title: t, value: t })),
        min: 1,
      },
      { onCancel: exitOnCancel }
    );
    for (const type of depTypes.types as string[]) {
      const cmd = await prompts(
        [
          {
            type: 'text',
            name: 'path',
            message: `Path for ${type}`,
            initial: '.',
          },
          {
            type: 'text',
            name: 'command',
            message: `Command for ${type}`,
            initial: DEFAULT_DEPENDENCY_COMMANDS[type] ?? '',
          },
        ],
        { onCancel: exitOnCancel }
      );
      if (cmd.command?.trim()) {
        dependencies.push({ type: type as Dependency['type'], command: cmd.command.trim(), path: cmd.path?.trim() || '.' });
      }
    }
  }

  const databases: Database[] = [];
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const addDb = await prompts(
      {
        type: 'confirm',
        name: 'value',
        message: databases.length === 0 ? 'Add a database? (optional)' : 'Add another database?',
        initial: databases.length === 0 ? false : false,
      },
      { onCancel: exitOnCancel }
    );
    if (!addDb.value) break;

    const dbChoice = await prompts(
      {
        type: 'select',
        name: 'type',
        message: 'Database type',
        choices: [...DATABASE_TYPES.map((t) => ({ title: t, value: t })), { title: 'None', value: 'none' }],
      },
      { onCancel: exitOnCancel }
    );
    if (dbChoice.type === 'none') break;

    const dbAnswers = await prompts(databasePrompts(dbChoice.type as Database['type']), { onCancel: exitOnCancel });
    const db: Database = {
      type: dbChoice.type as Database['type'],
      name: dbAnswers.name || undefined,
      version: dbAnswers.version || undefined,
      port: dbAnswers.port,
      user: dbAnswers.user || undefined,
      password: dbAnswers.password || undefined,
      database: dbAnswers.database || undefined,
    };
    const addMigrations = await prompts(
      { type: 'confirm', name: 'value', message: 'Add migrations?', initial: false },
      { onCancel: exitOnCancel }
    );
    if (addMigrations.value) {
      const mig = await prompts(
        [
          { type: 'text', name: 'path', message: 'Migrations path', initial: './migrations' },
          { type: 'text', name: 'command', message: 'Migrations command', initial: 'npm run migrate' },
        ],
        { onCancel: exitOnCancel }
      );
      db.migrations = [{ path: mig.path || './migrations', command: mig.command || 'npm run migrate' }];
    }
    const addSeed = await prompts(
      { type: 'confirm', name: 'value', message: 'Add seed command?', initial: false },
      { onCancel: exitOnCancel }
    );
    if (addSeed.value) {
      const seedCmd = await prompts(
        [
          { type: 'text', name: 'command', message: 'Seed command', initial: 'npm run seed' },
          { type: 'text', name: 'path', message: 'Seed path', initial: '.' },
        ],
        { onCancel: exitOnCancel }
      );
      db.seed = { command: seedCmd.command || 'npm run seed', path: seedCmd.path?.trim() || '.' };
    }
    databases.push(db);
  }

  const services: Service[] = [];
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const addService = await prompts(
      {
        type: 'confirm',
        name: 'value',
        message: services.length === 0 ? 'Add a service (e.g. RabbitMQ, Redis)? (optional)' : 'Add another service?',
        initial: false,
      },
      { onCancel: exitOnCancel }
    );
    if (!addService.value) break;

    const svcType = await prompts(
      { type: 'text', name: 'type', message: 'Service type (e.g. rabbitmq, redis)', initial: 'rabbitmq' },
      { onCancel: exitOnCancel }
    );
    const svcDefaults = SERVICE_DEFAULTS[svcType.type?.trim().toLowerCase()] ?? {};
    const svcDetails = await prompts(servicePrompts(svcDefaults), { onCancel: exitOnCancel });
    const svc: Record<string, any> = { ...svcType, ...svcDetails };
    if (svc.type?.trim()) {
      services.push({
        // Image names must be lowercase for Docker, and the type is used as the image name.
        type: svc.type.trim().toLowerCase(),
        version: svc.version || undefined,
        port: svc.port,
        ...(svc.management_port && svc.management_port > 0 ? { management_port: svc.management_port } : {}),
      });
    }
  }

  const addEnv = await prompts(
    { type: 'confirm', name: 'value', message: 'Add environment variables? (optional)', initial: true },
    { onCancel: exitOnCancel }
  );

  let env: Record<string, string> = {};
  if (addEnv.value) {
    env = { NODE_ENV: 'development' };
    if (databases.length > 0 && databases[0].type === 'postgresql') {
      const db = databases[0];
      env.DATABASE_URL = `postgresql://\${DB_USER}:\${DB_PASSWORD}@localhost:${db.port || 5432}/${db.database || 'myapp'}`;
    }
  }

  const dockerEnabled = await prompts(
    { type: 'confirm', name: 'value', message: 'Enable Docker Compose generation? (optional)', initial: true },
    { onCancel: exitOnCancel }
  );

  const docker = dockerEnabled.value
    ? { enabled: true, output_file: 'docker-compose.yml', network_name: 'dev-network', persist_data: true }
    : { enabled: false, output_file: 'docker-compose.yml', network_name: 'dev-network', persist_data: true };

  const raw: DevEnvConfig = {
    name: basic.name?.trim() || defaultName,
    version: basic.version?.trim() || '1.0.0',
    dependencies,
    databases,
    services,
    env,
    health_checks: [],
    docker,
  };

  const parsed = DevEnvConfigSchema.parse(raw);
  return parsed;
}

/**
 * Run the init wizard and write `.dev-env.yml` in the project root.
 * Exported for use by the CLI and by loadConfigOrPromptInit.
 */
export async function runInit(projectRoot: string): Promise<void> {
  if (!isInteractive()) {
    logger.error('No config found. Run `envkit init` in a terminal to create one.');
    throw new Error('Not in an interactive terminal. Run `envkit init` in a terminal to create a config file.');
  }

  const configPath = path.join(projectRoot, '.dev-env.yml');
  if (await fileExists(configPath)) {
    const overwrite = await prompts(
      { type: 'confirm', name: 'value', message: 'File .dev-env.yml already exists. Overwrite?', initial: false },
      { onCancel: exitOnCancel }
    );
    if (!overwrite.value) {
      logger.info('Skipped. Existing .dev-env.yml was not changed.');
      return;
    }
  }

  const config = await runWizard(projectRoot);
  // Only the preview is redacted. Keep the original config for writing.
  const preview = {
    ...config,
    databases: config.databases?.map(db =>
      db.password && !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(db.password)
        ? { ...db, password: '[REDACTED]' }
        : db
    ),
  };
  logger.output(yaml.dump(preview, { lineWidth: -1 }));
  checkConfigWarnings(preview);
  const review = await prompts(
    { type: 'confirm', name: 'value', message: 'Write .dev-env.yml?', initial: false },
    { onCancel: exitOnCancel }
  );
  if (!review.value) {
    logger.info('Cancelled. No files were changed.');
    return;
  }

  const yamlContent = yaml.dump(config, { lineWidth: -1 });
  await writeFile(configPath, yamlContent);
  logger.success(`Created ${configPath}`);

  await offerEnvExample(projectRoot, yamlContent);

  const steps = [];
  const variables = referencedVariables(yamlContent);
  if (variables.length) steps.push(`Set ${variables.join(', ')} in .env`);
  const hasServices = config.services?.length || config.databases?.some(db => db.type !== 'sqlite');
  if (config.docker?.enabled && hasServices) {
    const file = config.docker.output_file.trim();
    const flag = file && file !== 'docker-compose.yml' ? ` -f "${file}"` : '';
    steps.push('envkit generate', `docker compose${flag} up -d --wait`);
  }
  steps.push('envkit setup');
  logger.info(['Next steps:', ...steps].join('\n'));
}

/** Names of the `${VAR}` references in a config, in order of first use. */
export function referencedVariables(configText: string): string[] {
  const names = new Set<string>();
  for (const match of configText.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) names.add(match[1]);
  return [...names];
}

/**
 * The wizard writes `${DB_USER}`-style references, so the first `envkit setup` would warn about
 * unset variables. Offer a `.env.example` that lists them (never overwriting an existing one).
 */
async function offerEnvExample(projectRoot: string, configText: string): Promise<void> {
  const variables = referencedVariables(configText);
  const examplePath = path.join(projectRoot, '.env.example');
  if (variables.length === 0 || (await fileExists(examplePath))) return;

  const answer = await prompts(
    {
      type: 'confirm',
      name: 'value',
      message: `Create .env.example listing the ${variables.length} variable(s) this config uses?`,
      initial: true,
    },
    { onCancel: exitOnCancel }
  );
  if (!answer.value) {
    logger.info(`Define these variables in .env before running envkit setup: ${variables.join(', ')}`);
    return;
  }
  try {
    // 'wx' = create only if absent: a file that appeared while the prompt was open is never replaced.
    await fs.outputFile(examplePath, variables.map((name) => `${name}=`).join('\n') + '\n', { flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      logger.info('.env.example already exists, so it was left unchanged.');
      return;
    }
    throw err;
  }
  logger.success(`Created ${examplePath}`);
  logger.info('Copy it to .env and fill in the values (keep .env out of version control).');
}
