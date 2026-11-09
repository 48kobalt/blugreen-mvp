import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../src/lib/config.js';

// Bicep writes string(true) as "True"; Dev's invite codes were off because of it (2026-11-09).
describe('true/false settings', () => {
  afterEach(() => {
    delete process.env.REQUIRE_ACCESS_CODE;
  });

  it('reads True, true and TRUE as on, and False as off', () => {
    for (const v of ['True', 'true', 'TRUE', ' true ']) {
      process.env.REQUIRE_ACCESS_CODE = v;
      expect(config().requireAccessCode).toBe(true);
    }
    process.env.REQUIRE_ACCESS_CODE = 'False';
    expect(config().requireAccessCode).toBe(false);
  });
});
