import type { AssistQuery, AssistReply, AssistSelection, AssistState } from '@ayano/input-assist';
import { isCode, isLeft, isWord, record } from '../../components/_shared/assist.ts';
import { pairs, phrases, readings } from './phrases.ts';
import { createLearning, type History } from './learning.ts';

export interface Lexicon {
  lookup(code: string): { word: string; pinyin: string; pinned: boolean }[];
  tails(left: string): { text: string; pinned: boolean }[];
}
interface Sources {
  history?: History | undefined;
  books?: Lexicon | undefined;
  dictionary?: { get(left: string): string[] | undefined; close(): void } | undefined;
}

export function switches(config: unknown) {
  const options = record(config) ? config : {};
  return {
    context: options['contextAssist'] !== false,
    learning: options['personalLearning'] !== false,
    lexicons: options['useLexicons'] !== false,
  };
}

function valid(input: unknown, state: AssistState): input is AssistQuery {
  return record(input) && input['revision'] === state.revision &&
    (isLeft(input['left']) || input['left'] === null) &&
    (isCode(input['code']) || (input['code'] === '' && state.context && !!input['left']));
}

function selected(input: unknown, state: AssistState): input is AssistSelection {
  return valid(input, state) && input.left !== null && 'word' in input && isWord(input.word);
}

// 不接收正文和原候选。只给出优先词、可补入的词和联想，选词仍由面板处理。
export function createEngine(state: AssistState, sources: Sources = {}) {
  const personal = state.learning ? createLearning(sources.history) : undefined;
  const books = state.lexicons ? sources.books : undefined;
  const dictionary = state.context ? sources.dictionary : undefined;

  function suggest(left: string): string[] {
    const result = new Set<string>();
    function include(words?: string[]) {
      for (const word of words ?? []) {
        if (result.size >= 8) break;
        if (isWord(word) && !left.endsWith(word)) result.add(word);
      }
    }
    include(personal?.personal(left, ''));
    for (let i = 0; i <= left.length - Math.min(2, left.length); i++) {
      const suffix = left.slice(i);
      const common = phrases.get(suffix);
      const extra = books?.tails(suffix) ?? [];
      include(extra.filter(e => e.pinned).map(e => e.text));
      include(common);
      include(extra.filter(e => !e.pinned).map(e => e.text));
      if (!common) include(dictionary?.get(suffix));
      if (common || result.size >= 4) break;
    }
    return [...result];
  }

  function query(input: unknown): AssistReply | null {
    if (!valid(input, state)) return null;
    const { revision, left, code } = input;
    if (!code) return { revision, prefer: [], extra: [], words: left ? suggest(left) : [] };
    const entries = books?.lookup(code) ?? [];
    const priority = new Set<string>();
    for (const row of entries) if (row.pinned) priority.add(row.word);
    if (left !== null) {
      for (const word of personal?.personal(left, code) ?? []) priority.add(word);
      if (state.context) {
        for (let i = 0; i < left.length; i++) {
          for (const entry of pairs.get(left.slice(i)) ?? []) {
            if (entry.code === code) priority.add(entry.word);
          }
        }
      }
    }
    const prefer = [...priority].slice(0, 32).map(text => {
      const reading = readings.get(text);
      return reading?.code === code ? { text, pinyin: reading.pinyin } : { text };
    });
    const extra = entries.slice(0, 16).map(({ word, pinyin }) => ({ text: word, pinyin }));
    return { revision, prefer, extra, words: [] };
  }

  return {
    query,
    confirm(input: unknown) {
      if (personal && selected(input, state)) personal.learn(input);
    },
    close() {
      personal?.close();
      dictionary?.close();
    },
  };
}
