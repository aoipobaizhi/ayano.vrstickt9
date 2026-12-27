import type { CandidateItem, Remote } from '@konkon-lab/foxpanel-sdk';
import type { AssistCalls, AssistQuery, AssistReply, AssistSelection, AssistState } from '@ayano/input-assist';
import { digits, isWord, record } from '../../components/_shared/assist.ts';
import type { InputKeyboard } from './input.ts';

export type Choice = CandidateItem | { text: string; pinyin: string; extra: true };
export interface AssistClient {
  readonly state: AssistState | null;
  query(input: AssistQuery): Promise<unknown>;
  confirm(selection: AssistSelection): void;
}

// 未安装、全部关闭、版本不符都按无扩展处理。
function readState(value: unknown): AssistState | null {
  if (!record(value)) return null;
  const { protocol, revision, context, learning, lexicons } = value;
  if (protocol !== 1 || typeof revision !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(revision) ||
      typeof context !== 'boolean' || typeof learning !== 'boolean' || typeof lexicons !== 'boolean' ||
      !(context || learning || lexicons)) return null;
  return { protocol, revision, context, learning, lexicons };
}

export function connectAssist(remote: Remote<AssistState, AssistCalls>, changed: () => void): AssistClient {
  let state = readState(remote.state);
  const client = {
    get state() { return state; },
    query(input: AssistQuery) { return remote.call('query', input); },
    confirm(selection: AssistSelection) {
      if (state?.learning && state.revision === selection.revision) remote.tell('confirm', selection);
    },
  };
  remote.watch(value => {
    const next = readState(value);
    if (!state && !next) return;
    state = next;
    changed();
  });
  return client;
}

const mode = (kb: InputKeyboard) => typeof kb.mode === 'string' ? kb.mode : kb.mode?.id;

export function sameMode(a: InputKeyboard, b: InputKeyboard): boolean {
  return a.lang === b.lang && mode(a) === mode(b) && a.pack?.schema === b.pack?.schema &&
    a.pack?.layoutName === b.pack?.layoutName && a.status === b.status &&
    !!a.dictating === !!b.dictating && !!a.settings?.pinMessage === !!b.settings?.pinMessage;
}

export function sameDraft(a: InputKeyboard, b: InputKeyboard): boolean {
  return sameMode(a, b) && a.text === b.text && a.caret === b.caret &&
    a.selStart === b.selStart && a.selEnd === b.selEnd;
}

export function sameCandidates(a: InputKeyboard, b: InputKeyboard): boolean {
  const current = a.candidates ?? [], previous = b.candidates ?? [];
  return a.composition === b.composition && a.candidatesNext === b.candidatesNext &&
    current.length === previous.length && current.every((item, i) =>
      item.index === previous[i]?.index && item.text === previous[i]?.text);
}

function canUse(kb: InputKeyboard): kb is InputKeyboard & { caret: number } {
  const id = mode(kb);
  return kb.status === 'ready' && kb.pack?.schema === 't9_pinyin' && kb.pack.layoutName === 't9-keys' &&
    (!id || id === 'simplified') && !kb.dictating && !kb.settings?.pinMessage &&
    kb.caret !== undefined && kb.caret <= kb.text.length &&
    (kb.selStart ?? kb.caret) === kb.caret && (kb.selEnd ?? kb.caret) === kb.caret;
}

// 查询参数只包含数字编码和必要的短前文。粘贴板、整段草稿、候选和语音输入均不转发。
export function requestFor(kb: InputKeyboard, state: AssistState): AssistQuery | null {
  if (!canUse(kb)) return null;
  const code = digits(kb.composition ?? '');
  const left = !state.context && !state.learning ? null : kb.caret === 0 ? '' :
    kb.text.slice(Math.max(0, kb.caret - 4), kb.caret).match(/[\u3400-\u9fff]+$/u)?.[0] ?? null;
  if (!code && (kb.composition || kb.candidates?.length || !state.context || !left || kb.caret !== kb.text.length)) return null;
  if (code && left === null && !state.lexicons) return null;
  return { revision: state.revision, code, left };
}

export function confirmed(before: InputKeyboard, after: InputKeyboard, word: string): boolean {
  if (!canUse(before) || !canUse(after) || !sameMode(before, after) || !isWord(word) ||
      after.composition || after.candidates?.length || after.caret !== before.caret + word.length) return false;
  return after.text === before.text.slice(0, before.caret) + word + before.text.slice(before.caret);
}

function entries(value: unknown, code: string, extra: boolean): boolean {
  if (!Array.isArray(value) || value.length > (extra ? 16 : 32)) return false;
  for (const row of value) {
    if (!record(row) || !isWord(row['text'])) return false;
    const spelling = row['pinyin'];
    if (!extra && spelling === undefined) continue;
    if (typeof spelling !== 'string' || spelling.length > 56 || !/^[a-z]{1,6}(?: [a-z]{1,6}){0,7}$/.test(spelling) ||
        spelling.split(' ').length !== row['text'].length || digits(spelling) !== code) return false;
  }
  return true;
}

export function validReply(value: unknown, request: AssistQuery, state: AssistState): value is AssistReply {
  if (!record(value) || value['revision'] !== request.revision || request.revision !== state.revision ||
      !entries(value['prefer'], request.code, false) || !entries(value['extra'], request.code, true)) return false;
  const { words, extra, prefer } = value;
  if (!Array.isArray(extra) || !Array.isArray(prefer) || !Array.isArray(words) || words.length > 8) return false;
  if (request.code) return !words.length && (state.lexicons || !extra.length);
  if (extra.length || prefer.length || !state.context) return false;
  for (const word of words) if (!isWord(word)) return false;
  return new Set(words).size === words.length;
}

// 原生候选保留输入引擎的索引。扩展只能补词和指定优先显示的文字。
export function mergeChoices(native: CandidateItem[], reply: AssistReply) {
  const choices: Choice[] = [...native];
  const known = new Set(native.map(item => item.text));
  const extras: Choice[] = [];
  for (const { text, pinyin } of reply.extra) {
    if (known.has(text)) continue;
    known.add(text);
    extras.push({ text, pinyin, extra: true });
    if (extras.length === 4) break;
  }
  choices.splice(Math.min(1, choices.length), 0, ...extras);
  for (const { text, pinyin } of reply.prefer) {
    const item = choices.find(item => item.text === text);
    if (!item) continue;
    if (choices[0] !== item) {
      choices.splice(choices.indexOf(item), 1);
      choices.unshift(item);
      return { choices, spelling: pinyin };
    }
    break;
  }
  return { choices, spelling: undefined };
}
