import { DevEnvConfig, DevEnvConfigSchema } from '../../types/config';
import { logger } from '../../utils/logger';
import { effectiveDbPort } from './defaults';

/**
 * Validate configuration object
 */
export function validateConfig(config: any): DevEnvConfig {
  try {
    return DevEnvConfigSchema.parse(config);
  } catch (error: any) {
    if (error.name === 'ZodError') {
      const issues = error.issues.map((issue: any) => {
        const path = issue.path.join('.');
        return `  - ${path}: ${issue.message}`;
      }).join('\n');
      
      throw new Error(`Configuration validation failed:\n${issues}`);
    }
    throw error;
  }
}

/**
 * Check for common configuration issues and warn
 */
function isLiteralSecret(value: unknown): boolean {
  // A real secret is a non-empty scalar value that is not an unresolved ${VAR}
  // placeholder. Raw YAML scalars can be numbers or booleans even though the
  // schema normalizes env values to strings.
  if (value === null || value === undefined) return false;
  const text = String(value);
  return text.length > 0 && !text.includes('${');
}

const SECRET_KEY_WORDS = ['password', 'secret', 'token', 'key', 'pass', 'auth', 'apikey'];

// True only when the env key clearly NAMES a secret, judged by its last
// underscore/hyphen segment — so DB_PASSWORD / API_KEY match, but benign keys
// like PASSWORD_RESET_URL (ends in "url") do not.
function isSecretEnvKey(key: string): boolean {
  const last = key.split(/[_-]/).pop()?.toLowerCase() ?? '';
  return SECRET_KEY_WORDS.includes(last);
}

/**
 * Check for common configuration issues. Each issue is logged as a warning and
 * also returned, so callers (e.g. `validate --strict`) can act on them.
 *
 * `config` is the resolved config; pass `rawConfig` (the file as written) so secrets
 * supplied through ${VAR} are not reported as hardcoded.
 */
export function checkConfigWarnings(config: DevEnvConfig, rawConfig?: DevEnvConfig): string[] {
  const warnings: string[] = [];
  const warn = (msg: string): void => {
    warnings.push(msg);
    logger.warn(msg);
  };

  // Check for hardcoded secrets in known secret locations (should be in .env).
  // Only inspect real secret fields so keys like `password_reset_url` don't false-positive:
  //   - database passwords
  //   - env values whose KEY looks secret-bearing (password/secret/token/key/auth)
  // Inspect the config as written (rawConfig) when available: after ${VAR} resolution a
  // correctly externalized secret is indistinguishable from a hardcoded one.
  const secretSource = rawConfig ?? config;
  const hardcodedDbPassword = secretSource.databases?.some((db) => isLiteralSecret(db.password));
  const hardcodedEnvSecret = Object.entries(secretSource.env ?? {}).some(
    ([key, value]) => isSecretEnvKey(key) && isLiteralSecret(value)
  );
  if (hardcodedDbPassword || hardcodedEnvSecret) {
    warn(
      'Warning: Hardcoded secrets detected in configuration file.\n' +
      'Consider using environment variables (${VAR_NAME}) and .env file for secrets.'
    );
  }

  // Check for missing database credentials
  config.databases?.forEach((db, index) => {
    if (db.type === 'postgresql' || db.type === 'mysql' || db.type === 'mariadb') {
      if (!db.user || !db.password) {
        warn(
          `Database ${index + 1} (${db.type}) is missing user or password.\n` +
          'Make sure to set these via environment variables or .env file.'
        );
      }
    }
  });

  // Check for host-port conflicts. Databases fall back to their type's default port
  // (that is what the generated compose publishes), and services also publish management_port.
  const portOwners = new Map<number, string>();
  const claimPort = (port: number | undefined, owner: string): void => {
    if (port === undefined) return;
    const existing = portOwners.get(port);
    if (existing) {
      warn(`Port ${port} is used by multiple services (${existing} and ${owner}). This may cause conflicts.`);
    } else {
      portOwners.set(port, owner);
    }
  };

  config.databases?.forEach((db, index) => {
    claimPort(effectiveDbPort(db), `database ${db.name ?? `${db.type} #${index + 1}`}`);
  });

  config.services?.forEach((service, index) => {
    const owner = `service ${service.type} #${index + 1}`;
    claimPort(service.port, owner);
    claimPort(service.management_port, `${owner} management`);
  });

  return warnings;
}
