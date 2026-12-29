import * as util from 'util';

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

class Logger {
  private level: LogLevel = LogLevel.INFO;
  private colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    cyan: '\x1b[36m',
  };

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  getLevel(): LogLevel {
    return this.level;
  }

  private paint(text: string, color: string, stream: NodeJS.WriteStream = process.stderr): string {
    return stream.isTTY && process.env.NO_COLOR === undefined
      ? color + text + this.colors.reset
      : text;
  }

  private formatMessage(level: string, message: string, ...args: any[]): string {
    const timestamp = new Date().toISOString();
    const formattedArgs = args.map(arg => 
      typeof arg === 'object' ? util.inspect(arg, { depth: 2 }) : String(arg)
    ).join(' ');
    
    const text = `${message}${formattedArgs ? ' ' + formattedArgs : ''}`;

    // Verbose mode keeps the full diagnostic format (timestamp + level) for bug reports.
    if (this.level <= LogLevel.DEBUG) {
      return `[${timestamp}] [${level}] ${text}`;
    }
    // Normal output reads like a CLI, not a log file: plain text, with a label only where
    // the severity matters (and not twice when the message already starts with it).
    const label = level === 'WARN' ? 'Warning' : level === 'ERROR' ? 'Error' : '';
    return label && !text.startsWith(label) ? `${label}: ${text}` : text;
  }

  debug(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.DEBUG) {
      console.error(this.paint(this.formatMessage('DEBUG', message, ...args), this.colors.cyan));
    }
  }

  info(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.INFO) {
      console.error(this.paint(this.formatMessage('INFO', message, ...args), this.colors.green));
    }
  }

  warn(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.WARN) {
      console.warn(this.paint(this.formatMessage('WARN', message, ...args), this.colors.yellow));
    }
  }

  error(message: string, ...args: any[]): void {
    if (this.level <= LogLevel.ERROR) {
      console.error(this.paint(this.formatMessage('ERROR', message, ...args), this.colors.red));
    }
  }

  /** Progress/result lines for people: shown at the default level and below, hidden by `--quiet`. */
  success(message: string): void {
    if (this.level > LogLevel.INFO) return;
    console.log(this.paint(`✓ ${message}`, this.colors.green + this.colors.bright, process.stdout));
  }

  /**
   * The requested data itself (e.g. `snapshot list`): always printed to stdout, even with
   * `--quiet`, so scripts can rely on it.
   */
  output(message: string): void {
    console.log(message);
  }

  step(message: string): void {
    if (this.level > LogLevel.INFO) return;
    console.error(this.paint(`→ ${message}`, this.colors.blue));
  }
}

export const logger = new Logger();
