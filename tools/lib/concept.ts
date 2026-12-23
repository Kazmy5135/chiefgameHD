import { parseArgs } from 'node:util';

/** 效果图目录：参数 --concept-dir，其次环境变量。路径因机器而异，不写进仓库。 */
export function conceptDirectory(): string {
  const { values } = parseArgs({ options: { 'concept-dir': { type: 'string' } }, strict: false });
  const directory = values['concept-dir'] ?? process.env.CHIEFGAME_CONCEPT_DIR;
  if (typeof directory !== 'string')
    throw new Error('不知道效果图在哪：加 --concept-dir <目录>，或设环境变量 CHIEFGAME_CONCEPT_DIR');
  return directory;
}
