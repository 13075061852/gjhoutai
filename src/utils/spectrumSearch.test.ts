import { describe, expect, it } from 'vitest';
import { matchesSpectrumQuery, normalizeSpectrumSearchMode } from './spectrumSearch';

const sampleItems = [
  { title: '320G6-B1 A604202 DSC', category: '广俊', tags: ['320'] },
  { title: '320G6-B1 A512293 FTIR', category: '广俊', tags: ['320'] },
  { title: '320G6-B1 A512293 TGA', category: '广俊', tags: ['320'] },
  { title: '320G6-B1S A604201 FTIR', category: '广俊', tags: ['320'] },
  { title: '320G6-B11 A604175 FTIR', category: '广俊', tags: ['320'] },
  { title: '320G6-B15 A611191 FTIR', category: '广俊', tags: ['320'] },
  { title: '320G6-B16 A606055 DSC', category: '广俊', tags: ['320', 'PBT+PET'] },
  { title: '320G6-B1-X60 A604205 DSC', category: '广俊', tags: ['320'] },
  { title: 'X320G6-B1 A604206 DSC', category: '广俊', tags: ['320'] },
  { title: '320G6-B1S A604201 DSC', category: '广俊', tags: ['320', 'PBT'] },
];

describe('spectrumSearch', () => {
  it('normalizes search mode safely', () => {
    expect(normalizeSpectrumSearchMode('exact')).toBe('exact');
    expect(normalizeSpectrumSearchMode('fuzzy')).toBe('fuzzy');
    expect(normalizeSpectrumSearchMode('')).toBe('fuzzy');
    expect(normalizeSpectrumSearchMode(null)).toBe('fuzzy');
  });

  it('keeps substring behavior in fuzzy mode', () => {
    const matched = sampleItems.filter((item) => matchesSpectrumQuery(item, '320G6-B1', 'fuzzy'));
    expect(matched).toHaveLength(sampleItems.length);
  });

  it('matches only exact model tokens in exact mode (320G6-B1 excludes B1S/B11/B15/B16/B1-X60/X320G6-B1)', () => {
    const matched = sampleItems.filter((item) => matchesSpectrumQuery(item, '320G6-B1', 'exact'));
    expect(matched.map((item) => item.title)).toEqual([
      '320G6-B1 A604202 DSC',
      '320G6-B1 A512293 FTIR',
      '320G6-B1 A512293 TGA',
    ]);
  });

  it('supports case-insensitive multi-term exact matching for model + batch', () => {
    const matched = sampleItems.filter((item) => matchesSpectrumQuery(item, '320g6-b1 a512293', 'exact'));
    expect(matched.map((item) => item.title)).toEqual([
      '320G6-B1 A512293 FTIR',
      '320G6-B1 A512293 TGA',
    ]);
  });

  it('does not falsely match partial batch prefixes or compound tags like PBT+PET when querying PBT', () => {
    expect(matchesSpectrumQuery(sampleItems[1], 'A51229', 'exact')).toBe(false);
    expect(matchesSpectrumQuery(sampleItems[1], 'A512293', 'exact')).toBe(true);

    const pbtMatched = sampleItems.filter((item) => matchesSpectrumQuery(item, 'PBT', 'exact'));
    expect(pbtMatched.map((item) => item.title)).toEqual(['320G6-B1S A604201 DSC']);
  });

  it('matches models separated by underscores, parentheses, or adjacent Chinese text in exact mode', () => {
    expect(matchesSpectrumQuery({ title: '320G6-B1_A604202_DSC' }, '320G6-B1', 'exact')).toBe(true);
    expect(matchesSpectrumQuery({ title: '320G6-B1(复测) A604202 DSC' }, '320G6-B1', 'exact')).toBe(true);
    expect(matchesSpectrumQuery({ title: '320G6-B1成核剂 DSC' }, '320G6-B1', 'exact')).toBe(true);
    expect(matchesSpectrumQuery({ title: '320G6-B1.5 A604202 DSC' }, '320G6-B1', 'exact')).toBe(false);
  });
});
