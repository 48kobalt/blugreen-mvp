import { describe, expect, it } from 'vitest';
import { mentionsHealth } from './terms';

describe('mentionsHealth', () => {
  it('spots pain and injury questions', () => {
    expect(mentionsHealth('Why do my feet hurt?')).toBe(true);
    expect(mentionsHealth(undefined, 'Foot pain on the course often comes from shoes')).toBe(true);
    expect(mentionsHealth('My elbow is sore after the range')).toBe(true);
    expect(mentionsHealth('I injured my wrist')).toBe(true);
  });
  it('leaves ordinary swing advice alone', () => {
    expect(mentionsHealth('Keep your back elbow close on the way down', 'What should I work on before my next round?')).toBe(false);
    expect(mentionsHealth('Use a stiff shaft and a strong grip')).toBe(false);
  });
});
