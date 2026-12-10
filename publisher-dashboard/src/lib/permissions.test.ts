import { describe, expect, it } from 'vitest';
import { getPageIdFromPath } from './permissions';

describe('getPageIdFromPath', () => {
  it('uses obituary permissions for the tributes page', () => {
    expect(getPageIdFromPath('/tributes')).toBe('obituaries');
    expect(getPageIdFromPath('/tributes/trb-1')).toBe('obituaries');
  });

  it('does not match unrelated paths as tributes', () => {
    expect(getPageIdFromPath('/tributes-extra')).toBeNull();
  });
});
