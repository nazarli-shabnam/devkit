import { logger, LogLevel } from '../../src/utils/logger';

describe('logger', () => {
  let consoleSpy: { log: jest.SpyInstance; warn: jest.SpyInstance; error: jest.SpyInstance };

  beforeEach(() => {
    consoleSpy = {
      log: jest.spyOn(console, 'log').mockImplementation(),
      warn: jest.spyOn(console, 'warn').mockImplementation(),
      error: jest.spyOn(console, 'error').mockImplementation(),
    };
  });

  afterEach(() => {
    logger.setLevel(LogLevel.INFO);
    Object.values(consoleSpy).forEach((s) => s.mockRestore());
  });

  it('setLevel changes verbosity', () => {
    logger.setLevel(LogLevel.ERROR);
    logger.info('should not appear');
    expect(consoleSpy.error).not.toHaveBeenCalled();
    expect(consoleSpy.log).not.toHaveBeenCalled();
    logger.error('should appear');
    expect(consoleSpy.error).toHaveBeenCalled();
  });

  it('debug is not emitted at INFO level', () => {
    logger.setLevel(LogLevel.INFO);
    logger.debug('hidden');
    expect(consoleSpy.error).not.toHaveBeenCalled();
  });

  it('debug is emitted at DEBUG level', () => {
    logger.setLevel(LogLevel.DEBUG);
    logger.debug('visible');
    expect(consoleSpy.error).toHaveBeenCalled();
  });

  it('separates progress on stderr from the result on stdout', () => {
    logger.info('info message');
    expect(consoleSpy.error).toHaveBeenCalledWith(expect.stringContaining('info message'));
    logger.success('done');
    expect(consoleSpy.log).toHaveBeenCalledTimes(1);
  });

  it('writes steps to stderr', () => {
    logger.step('next step');
    expect(consoleSpy.error).toHaveBeenCalledWith(expect.stringContaining('next step'));
  });

  it('warn is emitted at WARN level', () => {
    logger.setLevel(LogLevel.WARN);
    logger.info('hidden');
    expect(consoleSpy.error).not.toHaveBeenCalled();
    logger.warn('visible');
    expect(consoleSpy.log).not.toHaveBeenCalled();
    expect(consoleSpy.warn).toHaveBeenCalledWith(expect.stringContaining('visible'));
  });
});
