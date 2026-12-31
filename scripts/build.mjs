// 打包插件到上一级目录的 dist。用法：npm run build
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { id, version } = JSON.parse(readFileSync(join(root, 'claw.plugin.json'), 'utf8'));
if (basename(root) !== id) throw new Error(`目录名要和插件 id 一致：${id}`);
process.chdir(dirname(root));
mkdirSync('dist', { recursive: true });
const skip = ['node_modules', '.git', '.gitignore', '.gitattributes', 'package-lock.json', 'tests', 'scripts'];
execFileSync('tar', [...skip.map((name) => `--exclude=${id}/${name}`), '-czf', `dist/${id}.tar.gz`, id]);
console.log(`${id} ${version} → ../dist/${id}.tar.gz`);
