import * as path from 'path';
import * as yaml from 'js-yaml';
import { generateComposeContent } from '../../../src/core/docker/compose-generator';
import type { DevEnvConfig } from '../../../src/types/config';
import { logger } from '../../../src/utils/logger';

const templatesDir = path.resolve(__dirname, '../../../templates');

describe('compose-generator', () => {
  describe('generateComposeContent', () => {
    it('produces valid YAML (no obsolete version key) with network when config has no databases or services', () => {
      const config = {
        name: 'empty-app',
        docker: { network_name: 'my-network' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).not.toMatch(/^version:/m);
      expect(content).toContain('services:');
      expect(content).toContain('my-network');
      expect(content).toContain('networks:');
    });

    it('includes postgres and redis services from databases', () => {
      const config = {
        name: 'app',
        databases: [
          { type: 'postgresql' as const, port: 5432, database: 'mydb', host: 'localhost' },
          { type: 'redis' as const, port: 6379, host: 'localhost' },
        ],
        docker: { network_name: 'dev-network' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('postgres');
      expect(content).toContain('redis');
      expect(content).toContain('5432:5432');
      expect(content).toContain('6379:6379');
      expect(content).toContain('POSTGRES_DB');
      expect(content).toContain('mydb');
    });

    it('includes healthcheck for database services', () => {
      const config = {
        name: 'app',
        databases: [
          { type: 'postgresql' as const, port: 5432, host: 'localhost' },
          { type: 'redis' as const, port: 6379, host: 'localhost' },
        ],
        docker: { network_name: 'dev-network' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('healthcheck:');
      expect(content).toMatch(/pg_isready|postgres/);
      expect(content).toMatch(/redis-cli|ping/);
      expect(content).toContain('interval: "10s"');
    });

    it('skips sqlite (no container service)', () => {
      const config = {
        name: 'app',
        databases: [{ type: 'sqlite' as const, host: 'localhost' }],
        docker: {},
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).not.toMatch(/sqlite|sqlite_1/);
      expect(content).toContain('services:');
    });

    it('warns when a database has no Docker image (sqlite)', () => {
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation();
      try {
        const config = {
          name: 'app',
          databases: [{ type: 'sqlite' as const, name: 'localdb', host: 'localhost' }],
          docker: {},
        } as DevEnvConfig;
        generateComposeContent(config, templatesDir);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('localdb'));
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('adds a healthcheck to a generic service when a matching health_check provides a test', () => {
      const config = {
        name: 'app',
        services: [{ type: 'rabbitmq', port: 5672, host: 'localhost' }],
        health_checks: [
          { name: 'rabbitmq_1', type: 'rabbitmq', test: 'rabbitmq-diagnostics ping', interval: '30s', retries: 3 },
        ],
        docker: {},
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('healthcheck:');
      expect(content).toContain('rabbitmq-diagnostics ping');
      expect(content).toContain('interval: "30s"');
      expect(content).toContain('retries: 3');
    });

    it('does not auto-apply a DB healthcheck to a generic service by coincidental type', () => {
      const config = {
        name: 'app',
        services: [{ type: 'redis', port: 6379, host: 'localhost' }],
        docker: {},
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(Object.keys(require('js-yaml').load(content).services)).toContain('redis_1');
      expect(content).not.toContain('healthcheck:');
    });

    describe('matching health_checks entries', () => {
      const pg = (name?: string) => ({ type: 'postgresql' as const, name });
      const generate = (config: Partial<DevEnvConfig>) =>
        (yaml.load(generateComposeContent({ name: 'app', ...config } as DevEnvConfig, templatesDir)) as {
          services: Record<string, { healthcheck?: { test: string[]; interval: string; retries: number } }>;
        }).services;
      let warn: jest.SpyInstance;
      beforeEach(() => {
        warn = jest.spyOn(logger, 'warn').mockImplementation();
      });
      afterEach(() => warn.mockRestore());
      const unusedWarnings = () => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('Health check'));

      it('gives each database the entry that names it, not the first one of its type', () => {
        const services = generate({
          databases: [pg('main'), pg('analytics')],
          health_checks: [
            { name: 'main', type: 'postgresql', test: 'pg_isready -d main', interval: '1s', retries: 1 },
            { name: 'analytics', type: 'postgresql', test: 'pg_isready -d analytics', interval: '2s', retries: 2 },
          ],
        });
        expect(services.main.healthcheck).toMatchObject({ test: ['CMD-SHELL', 'pg_isready -d main'], interval: '1s', retries: 1 });
        expect(services.analytics.healthcheck).toMatchObject({ test: ['CMD-SHELL', 'pg_isready -d analytics'], interval: '2s', retries: 2 });
        expect(unusedWarnings()).toEqual([]);
      });

      it('does not hand an entry that names one service to another service of the same type', () => {
        const services = generate({
          databases: [pg('main'), pg('analytics')],
          health_checks: [{ name: 'analytics', type: 'postgresql', test: 'pg_isready -d analytics' }],
        });
        expect(services.main.healthcheck?.test).toEqual(['CMD-SHELL', 'pg_isready']);
        expect(services.analytics.healthcheck?.test).toEqual(['CMD-SHELL', 'pg_isready -d analytics']);
      });

      it('still falls back to the type when the entry names no service', () => {
        const services = generate({
          databases: [pg('main'), pg('analytics')],
          health_checks: [
            { name: 'main', type: 'postgresql', interval: '1s' },
            { name: 'any-postgres', type: 'postgresql', interval: '30s' },
          ],
        });
        expect(services.main.healthcheck?.interval).toBe('1s');
        expect(services.analytics.healthcheck?.interval).toBe('30s');
        expect(unusedWarnings()).toEqual([]);
      });

      it('accepts the generated service name, including renamed duplicates', () => {
        const services = generate({
          databases: [pg('my db'), pg('dup'), pg('dup')],
          health_checks: [
            { name: 'my_db', type: 'postgresql', interval: '1s' },
            { name: 'dup_2', type: 'postgresql', interval: '2s' },
          ],
        });
        expect(services.my_db.healthcheck?.interval).toBe('1s');
        expect(services.dup.healthcheck?.interval).toBe('10s');
        expect(services.dup_2.healthcheck?.interval).toBe('2s');
      });

      it('warns about an entry that no service uses', () => {
        generate({ databases: [pg('main')], health_checks: [{ name: 'cache', type: 'redis' }] });
        expect(unusedWarnings()).toEqual([expect.stringMatching(/"cache" \(redis\).*main/)]);
      });
    });

    it('includes custom service with port and management_port', () => {
      const config = {
        name: 'app',
        services: [
          { type: 'rabbitmq', port: 5672, management_port: 15672, host: 'localhost' },
        ],
        docker: {},
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('rabbitmq');
      expect(content).toContain('5672:5672');
      expect(content).toContain('15672:15672');
    });

    it('uses config.docker.network_name when provided', () => {
      const config = {
        name: 'app',
        docker: { network_name: 'custom-net' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('custom-net');
    });

    it('defaults network to dev-network when docker config is missing', () => {
      const config = { name: 'app' } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('dev-network');
    });

    it('includes healthcheck for mariadb and mongodb when in config', () => {
      const config = {
        name: 'app',
        databases: [
          { type: 'mariadb' as const, port: 3306, host: 'localhost' },
          { type: 'mongodb' as const, port: 27017, host: 'localhost' },
        ],
        docker: { network_name: 'dev-network' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      expect(content).toContain('healthcheck:');
      expect(content).toMatch(/mysqladmin|mongosh/);
      expect(content).toContain('interval: "10s"');
    });

    it('deduplicates service names when databases would collide', () => {
      const config = {
        name: 'app',
        databases: [
          { type: 'postgresql' as const, name: 'db', port: 5432, host: 'localhost' },
          { type: 'postgresql' as const, name: 'db', port: 5433, host: 'localhost' },
        ],
        docker: { network_name: 'dev-network' },
      } as DevEnvConfig;
      const content = generateComposeContent(config, templatesDir);
      // First one keeps name "db", second should get "db_2"
      const names = Object.keys(require('js-yaml').load(content).services);
      expect(names).toEqual(expect.arrayContaining(['db', 'db_2']));
    });

    describe('environment value rendering', () => {
      const yaml = require('js-yaml');
      const render = (password: string) =>
        generateComposeContent(
          {
            name: 'app',
            databases: [{ type: 'postgresql' as const, user: 'u', password, host: 'localhost' }],
          } as DevEnvConfig,
          templatesDir
        );
      const envOf = (content: string): string[] => yaml.load(content).services.postgresql_1.environment;

      it('does not HTML-escape special characters in values', () => {
        const pw = "p&ss=w'rd<>\"`";
        expect(envOf(render(pw))).toContain(`POSTGRES_PASSWORD=${pw}`);
      });

      it('keeps values containing ": " and " #" as a single literal list item', () => {
        expect(envOf(render('x: y'))).toContain('POSTGRES_PASSWORD=x: y');
        expect(envOf(render('a #b'))).toContain('POSTGRES_PASSWORD=a #b');
      });

      it('escapes $ so Compose does not interpolate literal values', () => {
        expect(envOf(render('pa$word'))).toContain('POSTGRES_PASSWORD=pa$$word');
      });

      it('keeps an unresolved ${NAME} reference so Compose can fill it in, but still escapes other $', () => {
        expect(envOf(render('${DB_PASSWORD}'))).toContain('POSTGRES_PASSWORD=${DB_PASSWORD}');
        expect(envOf(render('pw-${DB_PASSWORD}-$x'))).toContain('POSTGRES_PASSWORD=pw-${DB_PASSWORD}-$$x');
        // not a plain reference (default syntax / invalid name): treated as literal text
        expect(envOf(render('${A:-b}'))).toContain('POSTGRES_PASSWORD=$${A:-b}');
        expect(envOf(render('${1X}'))).toContain('POSTGRES_PASSWORD=$${1X}');
      });

      it('does not HTML-escape service names, images or versions', () => {
        const content = generateComposeContent(
          { name: 'app', services: [{ type: 'redis', version: '7&x', host: 'localhost' }] } as DevEnvConfig,
          templatesDir
        );
        expect(yaml.load(content).services.redis_1.image).toBe('redis:7&x');
        expect(content).not.toContain('&amp;');
      });
    });

    it('quotes free-form name/version/network so values cannot break YAML or inject keys', () => {
      const yaml = require('js-yaml');
      const content = generateComposeContent(
        {
          name: 'app',
          services: [{ type: 'redis', version: '7\n    privileged: true #x', host: 'localhost' }],
          docker: { network_name: 'n: x' },
        } as DevEnvConfig,
        templatesDir
      );
      const doc = yaml.load(content);
      expect(doc.services.redis_1.image).toBe('redis:7\n    privileged: true #x');
      expect(doc.services.redis_1.privileged).toBeUndefined();
      expect(doc.services.redis_1.networks).toEqual(['n: x']);
      expect(Object.keys(doc.networks)).toEqual(['n: x']);
    });

    it('quotes healthcheck interval/timeout so they cannot inject YAML keys', () => {
      const yaml = require('js-yaml');
      const content = generateComposeContent(
        {
          name: 'app',
          databases: [{ type: 'redis' as const, host: 'localhost' }],
          health_checks: [{ name: 'redis_1', type: 'redis', interval: '5s\n    privileged: true', timeout: '3s' }],
        } as DevEnvConfig,
        templatesDir
      );
      const svc = yaml.load(content).services.redis_1;
      expect(svc.privileged).toBeUndefined();
      expect(svc.healthcheck.interval).toBe('5s\n    privileged: true');
      expect(svc.healthcheck.timeout).toBe('3s');
    });

    describe('service name sanitization', () => {
      const namesOf = (config: Record<string, unknown>): string[] =>
        Object.keys(
          require('js-yaml').load(generateComposeContent({ name: 'app', ...config } as DevEnvConfig, templatesDir)).services
        );

      it('turns namespaced image types into valid service names', () => {
        expect(namesOf({ services: [{ type: 'bitnami/redis', port: 6379, host: 'localhost' }] })).toEqual(['bitnami_redis_1']);
        expect(namesOf({ services: [{ type: 'mcr.microsoft.com/mssql/server', host: 'localhost' }] })).toEqual([
          'mcr.microsoft.com_mssql_server_1',
        ]);
      });

      it('sanitizes explicit database names and warns', () => {
        const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
        expect(namesOf({ databases: [{ type: 'postgresql', name: 'my db!', host: 'localhost' }] })).toEqual(['my_db_']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('my db!'));
      });

      it('keeps valid names untouched and still de-duplicates', () => {
        expect(
          namesOf({
            databases: [
              { type: 'postgresql', name: 'app-db', host: 'localhost' },
              { type: 'postgresql', name: 'app-db', host: 'localhost' },
            ],
          })
        ).toEqual(['app-db', 'app-db_2']);
      });

      it('never produces an empty or symbol-leading name', () => {
        expect(namesOf({ databases: [{ type: 'redis', name: '***', host: 'localhost' }] })).toEqual(['service']);
        expect(namesOf({ databases: [{ type: 'redis', name: '.hidden', host: 'localhost' }] })).toEqual(['hidden']);
      });
    });

    describe('rabbitmq management image', () => {
      const imageFor = (svc: Record<string, unknown>): string => {
        const content = generateComposeContent(
          { name: 'app', services: [{ host: 'localhost', ...svc }] } as DevEnvConfig,
          templatesDir
        );
        return require('js-yaml').load(content).services.rabbitmq_1.image;
      };

      it('uses the -management tag when management_port is set', () => {
        expect(imageFor({ type: 'rabbitmq', version: '3.12', management_port: 15672 })).toBe('rabbitmq:3.12-management');
      });
      it('uses the management tag when no version is given', () => {
        expect(imageFor({ type: 'rabbitmq', management_port: 15672 })).toBe('rabbitmq:management');
      });
      it('does not double-append when the version already names management', () => {
        expect(imageFor({ type: 'rabbitmq', version: '3-management', management_port: 15672 })).toBe('rabbitmq:3-management');
      });
      it('leaves the plain tag when there is no management_port', () => {
        expect(imageFor({ type: 'rabbitmq', version: '3.12', port: 5672 })).toBe('rabbitmq:3.12');
      });
    });

    describe('mysql/mariadb users', () => {
      const envFor = (db: Record<string, unknown>): string[] => {
        const content = generateComposeContent(
          { name: 'app', databases: [{ type: 'mysql', host: 'localhost', ...db }] } as DevEnvConfig,
          templatesDir
        );
        return require('js-yaml').load(content).services.mysql_1.environment;
      };

      it('sets only MYSQL_ROOT_PASSWORD when user is root', () => {
        const env = envFor({ user: 'root', password: 'pw', database: 'app' });
        expect(env).toContain('MYSQL_ROOT_PASSWORD=pw');
        expect(env.some((e) => e.startsWith('MYSQL_USER='))).toBe(false);
        expect(env.some((e) => e.startsWith('MYSQL_PASSWORD='))).toBe(false);
      });

      it('still creates a regular user alongside the root password', () => {
        const env = envFor({ user: 'app', password: 'pw' });
        expect(env).toEqual(expect.arrayContaining(['MYSQL_ROOT_PASSWORD=pw', 'MYSQL_USER=app', 'MYSQL_PASSWORD=pw']));
      });
    });

    it('throws when templates dir has no docker-compose.hbs', () => {
      const fs = require('fs');
      const os = require('os');
      const emptyDir = path.join(os.tmpdir(), `devkit-no-template-${Date.now()}`);
      fs.mkdirSync(emptyDir, { recursive: true });
      try {
        const config = { name: 'app' } as DevEnvConfig;
        expect(() => generateComposeContent(config, emptyDir)).toThrow(
          /template not found|docker-compose\.hbs/
        );
      } finally {
        fs.rmSync(emptyDir, { recursive: true, force: true });
      }
    });
  });
});
