import { mountPreview } from '../ayano.vrstickt9/src/preview.ts';
import { createEngine } from '../ayano.inputassist/src/engine.ts';
import { mountBooks } from '../ayano.inputassist/src/book-pane.ts';
import { createDemoLibrary } from './demo-library.ts';
import type { AssistState } from '@ayano/input-assist';
import type { Habit, History } from '../ayano.inputassist/src/learning.ts';

const dialog = document.getElementById('assist-dialog');
const root = document.getElementById('books-host');
const context = document.getElementById('assist-context');
const learning = document.getElementById('assist-learning');
const lexicons = document.getElementById('assist-lexicons');
if (!(dialog instanceof HTMLDialogElement) || !root || !(context instanceof HTMLInputElement) ||
    !(learning instanceof HTMLInputElement) || !(lexicons instanceof HTMLInputElement)) throw Error('缺少增强练习控件');

const records = new Map<string, Habit>();
const history: History = {
  load: () => [...records.values()],
  save(row, limit) {
    const key = row.left + '/' + row.code + '/' + row.word;
    records.delete(key);
    records.set(key, row);
    const oldest = records.keys().next();
    if (records.size > limit && !oldest.done) records.delete(oldest.value);
  },
  close() {},
};
const library = createDemoLibrary(() => refresh());
let revision = 1;
const state: AssistState = { protocol: 1, revision: 'demo-1', context: true, learning: true, lexicons: true };
const create = () => createEngine(state, { history, books: library.reader });
let engine = create();
const trainer = mountPreview({
  get state() { return state.context || state.learning || state.lexicons ? state : null; },
  async query(input) { return engine.query(input); },
  confirm(choice) { engine.confirm(choice); },
});

const refresh = () => {
  engine.close();
  state.context = context.checked;
  state.learning = learning.checked;
  state.lexicons = lexicons.checked;
  state.revision = 'demo-' + ++revision;
  engine = create();
  trainer.refreshAssist();
};
for (const field of [context, learning, lexicons]) field.addEventListener('change', refresh);
for (const key of ['keydown', 'keyup']) dialog.addEventListener(key, e => e.stopPropagation());
document.getElementById('open-assist')?.addEventListener('click', () => {
  if (!root.shadowRoot) mountBooks(root, library.request, { expanded: true, demo: true });
  dialog.showModal();
});
document.getElementById('return-input')?.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => trainer.focus());
