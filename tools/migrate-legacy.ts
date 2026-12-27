// 一体版的可选离线迁移。只有命令行指定 --apply 才写入，组件运行时不接触其他组件的数据目录。
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempDisposableSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const tables = {
  'habits.sqlite3': ['SELECT preceding,code,word,uses,used FROM habits LIMIT 0'],
  'lexicons.sqlite3': [
    'SELECT id,name,origin,file,enabled,count FROM books LIMIT 0',
    'SELECT book,word,code,pinyin,weight FROM terms LIMIT 0',
  ],
};

function inspect(file: string, checks: string[]) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    if (db.prepare('PRAGMA user_version').get()?.['user_version'] !== 1 ||
        db.prepare('PRAGMA quick_check').get()?.['quick_check'] !== 'ok') {
      throw Error('源数据库版本或完整性检查失败，未迁移。');
    }
    for (const check of checks) db.prepare(check).all();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function migrate(data: string, write = false): Promise<string[]> {
  const base = realpathSync(resolve(data));
  const source = join(base, 'ayano.vrstickt9');
  const dest = join(base, 'ayano.inputassist');
  const notes: string[] = [];
  const planned: [string, string[]][] = [];
  for (const folder of [source, dest]) {
    if (existsSync(folder) && (!lstatSync(folder).isDirectory() || realpathSync(folder) !== folder)) {
      throw Error('请使用真实的组件数据文件夹。');
    }
  }
  for (const [name, checks] of Object.entries(tables)) {
    const from = join(source, name);
    if (!existsSync(from)) { notes.push('源文件不存在 ' + name); continue; }
    if (!lstatSync(from).isFile()) throw Error('源文件无效 ' + name);
    if (['', '-wal', '-shm', '-journal'].some(suffix => existsSync(join(dest, name + suffix)))) {
      notes.push('目标已存在，跳过 ' + name);
      continue;
    }
    inspect(from, checks).close();
    planned.push([name, checks]);
    if (!write) notes.push('可迁移 ' + name);
  }
  if (!write || !planned.length) return notes;
  mkdirSync(dest, { recursive: true });
  using stage = mkdtempDisposableSync(join(dest, 'migration-'));
  if (dirname(realpathSync(stage.path)) !== dest) throw Error('迁移临时目录越界。');
  for (const [name, checks] of planned) {
    const db = inspect(join(source, name), checks);
    const snapshot = join(stage.path, name);
    try { await backup(db, snapshot); } finally { db.close(); }
    inspect(snapshot, checks).close();
  }
  for (const [name] of planned) {
    copyFileSync(join(stage.path, name), join(dest, name), constants.COPYFILE_EXCL);
    notes.push('已复制并保留原文件 ' + name);
  }
  return notes;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const data = args[0];
  if (!data || data.startsWith('-') || args.length > 2 || (args[1] && args[1] !== '--apply')) {
    throw Error('用法为 node tools/migrate-legacy.ts <FoxPanel 数据目录> [--apply]');
  }
  const write = args[1] === '--apply';
  if (!write) console.log('仅检查，不复制。退出 FoxPanel 后加 --apply 执行迁移。');
  for (const message of await migrate(data, write)) console.log(message);
}
