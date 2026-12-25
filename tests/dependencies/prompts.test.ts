import prompts from 'prompts';

describe('prompts dependency', () => {
  it('resolves an injected answer without requiring interactive input', async () => {
    prompts.inject(['offline answer']);

    await expect(
      prompts({ type: 'text', name: 'value', message: 'Provide a test answer' })
    ).resolves.toEqual({ value: 'offline answer' });
  });
});
