import { describe, it, expect } from 'vitest';
import {
  listTemplateTypes,
  generateChallenge,
  generateRandomChallenge,
  normalizeAnswer,
} from '../src/generator.js';

function sequenceRng(values) {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return value;
  };
}

describe('generator', () => {
  it('exposes the 5 v1.1.0 templates', () => {
    expect(listTemplateTypes()).toEqual([
      'bubble-sort-swaps',
      'loop-trace',
      'array-slice-index',
      'off-by-one-bug',
      'binary-search-steps',
    ]);
  });

  it('generates deterministic bubble-sort-swaps challenges', () => {
    // First shuffle step swaps 20 to index 0; remaining steps stay in place -> [20, 2, 3, 4, 5]
    const rng = sequenceRng([0, ...Array(18).fill(0.99)]);
    const challenge = generateChallenge('bubble-sort-swaps', rng);

    expect(challenge.type).toBe('bubble-sort-swaps');
    expect(challenge.points).toBe(15);
    expect(challenge.codeSnippet).toContain('[20, 2, 3, 4, 5]');
    expect(challenge.expectedAnswer).toBe('4');
  });

  it('generates deterministic loop-trace challenges', () => {
    const lowChallenge = generateChallenge('loop-trace', sequenceRng([0, 0, 0, 0]));
    expect(lowChallenge.expectedAnswer).toBe('9');
    expect(lowChallenge.points).toBe(10);

    const midChallenge = generateChallenge('loop-trace', sequenceRng([0.99, 0.5, 0.99, 0.5]));
    expect(midChallenge.expectedAnswer).toBe('50');
  });

  it('generates deterministic array-slice-index challenges', () => {
    const challenge = generateChallenge('array-slice-index', () => 0);
    expect(challenge.type).toBe('array-slice-index');
    expect(challenge.codeSnippet).toContain('const arr = [2, 3, 4, 5, 6, 7];');
    expect(challenge.codeSnippet).toContain('arr.slice(1, 3)');
    expect(challenge.codeSnippet).toContain('part[0]');
    expect(challenge.expectedAnswer).toBe('3');
  });

  it('generates all three line variants for off-by-one-bug', () => {
    const line2 = generateChallenge('off-by-one-bug', () => 0);
    expect(line2.expectedAnswer).toBe('2');
    expect(line2.codeSnippet).toContain('2:   let sum = 1;');

    const line3 = generateChallenge('off-by-one-bug', () => 0.4);
    expect(line3.expectedAnswer).toBe('3');
    expect(line3.codeSnippet).toContain('i <= arr.length');

    const line4 = generateChallenge('off-by-one-bug', () => 0.9);
    expect(line4.expectedAnswer).toBe('4');
    expect(line4.codeSnippet).toContain('4:     sum += i;');
  });

  it('generates deterministic binary-search-steps challenges', () => {
    const challenge = generateChallenge('binary-search-steps', () => 0);
    expect(challenge.type).toBe('binary-search-steps');
    expect(challenge.points).toBe(20);
    expect(challenge.codeSnippet).toContain('const arr = [2, 4, 6, 8, 10, 12, 14];');
    expect(challenge.codeSnippet).toContain('const target = 2;');
    expect(challenge.expectedAnswer).toBe('3');
  });

  it('throws on unknown template type', () => {
    expect(() => generateChallenge('non-existent')).toThrow(/Unknown challenge template type/);
  });

  it('selects a random challenge deterministically when given an rng', () => {
    const challenge = generateRandomChallenge(() => 0);
    expect(challenge.type).toBe('bubble-sort-swaps');
    expect(challenge.prompt.length).toBeGreaterThan(0);
    expect(challenge.codeSnippet.length).toBeGreaterThan(0);
  });

  it('normalizes answers by trimming and lowercasing', () => {
    expect(normalizeAnswer('  42 ')).toBe('42');
    expect(normalizeAnswer(15)).toBe('15');
    expect(normalizeAnswer('  True  ')).toBe('true');
    expect(normalizeAnswer(null)).toBe('');
  });
});
