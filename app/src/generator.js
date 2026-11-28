'use strict';

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function shuffle(rng, items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function normalizeAnswer(value) {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value).trim().toLowerCase();
}

function buildNumberPool(max) {
  const pool = [];
  for (let n = 1; n <= max; n += 1) {
    pool.push(n);
  }
  return pool;
}

const TEMPLATES = {
  'bubble-sort-swaps': {
    title: 'Bubble Sort: Pass 1 Swaps',
    points: 15,
    generate(rng) {
      const arr = shuffle(rng, buildNumberPool(20)).slice(0, 5);
      const working = [...arr];
      let swaps = 0;

      for (let i = 0; i < working.length - 1; i += 1) {
        if (working[i] > working[i + 1]) {
          const tmp = working[i];
          working[i] = working[i + 1];
          working[i + 1] = tmp;
          swaps += 1;
        }
      }

      return {
        type: 'bubble-sort-swaps',
        title: 'Bubble Sort: Pass 1 Swaps',
        prompt: 'How many adjacent swaps occur during Pass 1 of ascending Bubble Sort on this array? Reply with an integer.',
        codeSnippet: `const arr = [${arr.join(', ')}];\n// Count swaps performed in Pass 1 (i = 0 .. arr.length - 2)`,
        expectedAnswer: String(swaps),
        points: 15,
      };
    },
  },

  'loop-trace': {
    title: 'Loop Output Trace',
    points: 10,
    generate(rng) {
      const start = randInt(rng, 1, 5);
      const iterations = randInt(rng, 3, 5);
      const step = randInt(rng, 1, 3);
      const addend = randInt(rng, 1, 4);
      const limit = start + iterations * step;

      let sum = 0;
      for (let i = start; i < limit; i += step) {
        sum += i + addend;
      }

      return {
        type: 'loop-trace',
        title: 'Loop Output Trace',
        prompt: 'What integer does this JavaScript snippet log to the console?',
        codeSnippet: [
          'let sum = 0;',
          `for (let i = ${start}; i < ${limit}; i += ${step}) {`,
          `  sum += i + ${addend};`,
          '}',
          'console.log(sum);',
        ].join('\n'),
        expectedAnswer: String(sum),
        points: 10,
      };
    },
  },

  'array-slice-index': {
    title: 'Array Slice & Index',
    points: 10,
    generate(rng) {
      const arr = shuffle(rng, buildNumberPool(25)).slice(0, 6);
      const start = randInt(rng, 1, 2);
      const end = randInt(rng, start + 2, 6);
      const sliced = arr.slice(start, end);
      const idx = randInt(rng, 0, sliced.length - 1);

      return {
        type: 'array-slice-index',
        title: 'Array Slice & Index',
        prompt: 'What integer does this JavaScript snippet log to the console?',
        codeSnippet: [
          `const arr = [${arr.join(', ')}];`,
          `const part = arr.slice(${start}, ${end});`,
          `console.log(part[${idx}]);`,
        ].join('\n'),
        expectedAnswer: String(sliced[idx]),
        points: 10,
      };
    },
  },

  'off-by-one-bug': {
    title: 'Spot the Buggy Line',
    points: 15,
    generate(rng) {
      const variant = randInt(rng, 0, 2);
      const buggyLine = variant + 2;

      const line2 = variant === 0 ? '  let sum = 1;' : '  let sum = 0;';
      const line3 = variant === 1
        ? '  for (let i = 0; i <= arr.length; i++)'
        : '  for (let i = 0; i < arr.length; i++)';
      const line4 = variant === 2 ? '    sum += i;' : '    sum += arr[i];';

      return {
        type: 'off-by-one-bug',
        title: 'Spot the Buggy Line',
        prompt: 'This function should return the sum of all numbers in arr. Which line number (2, 3, or 4) contains the bug?',
        codeSnippet: [
          '1: function sumArray(arr) {',
          `2: ${line2}`,
          `3: ${line3}`,
          `4: ${line4}`,
          '5:   return sum; }',
        ].join('\n'),
        expectedAnswer: String(buggyLine),
        points: 15,
      };
    },
  },

  'binary-search-steps': {
    title: 'Binary Search: Step Count',
    points: 20,
    generate(rng) {
      const start = randInt(rng, 2, 10);
      const step = randInt(rng, 2, 5);
      const arr = [];
      for (let i = 0; i < 7; i += 1) {
        arr.push(start + i * step);
      }
      const targetIdx = randInt(rng, 0, arr.length - 1);
      const target = arr[targetIdx];

      let lo = 0;
      let hi = arr.length - 1;
      let steps = 0;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        steps += 1;
        if (arr[mid] === target) {
          break;
        }
        if (arr[mid] < target) {
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      return {
        type: 'binary-search-steps',
        title: 'Binary Search: Step Count',
        prompt: 'How many midpoint checks does standard binary search (mid = Math.floor((lo + hi) / 2)) perform to find target in this sorted array? Reply with an integer.',
        codeSnippet: [
          `const arr = [${arr.join(', ')}];`,
          `const target = ${target};`,
          '// Standard binary search with mid = Math.floor((lo + hi) / 2)',
        ].join('\n'),
        expectedAnswer: String(steps),
        points: 20,
      };
    },
  },
};

function listTemplateTypes() {
  return Object.keys(TEMPLATES);
}

function generateChallenge(type, rng = Math.random) {
  const template = TEMPLATES[type];
  if (!template) {
    throw new Error(`Unknown challenge template type: ${type}`);
  }
  return template.generate(rng);
}

function generateRandomChallenge(rng = Math.random) {
  const types = listTemplateTypes();
  const chosenType = types[randInt(rng, 0, types.length - 1)];
  return generateChallenge(chosenType, rng);
}

module.exports = {
  TEMPLATES,
  listTemplateTypes,
  generateChallenge,
  generateRandomChallenge,
  normalizeAnswer,
  randInt,
  shuffle,
};
