/**
 * Trivial scaffold test (phases.md 1.0 DONE criterion): SchemeByte values are the
 * locked descriptor scheme bytes from architecture.md §4.2 / ADR-006.
 */
import { describe, expect, it } from 'vitest';
import { DESCRIPTOR_LENGTH, SchemeByte } from './descriptor';

describe('descriptor SchemeByte', () => {
  it('locks the scheme byte values (ADR-006)', () => {
    expect(SchemeByte.Ecdsa).toBe(0x00);
    expect(SchemeByte.MlDsa44).toBe(0x01);
    expect(SchemeByte.SlhDsa128s).toBe(0x02);
    expect(SchemeByte.MlKem768).toBe(0x03);
  });

  it('descriptor wire format is 4 bytes', () => {
    expect(DESCRIPTOR_LENGTH).toBe(4);
  });
});
