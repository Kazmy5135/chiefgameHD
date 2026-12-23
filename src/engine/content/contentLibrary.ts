import { z } from 'zod';

/** content/ 下全部 JSON 配置。路径从 content/ 算起、不带扩展名：`scenes/test_bench`。 */
export class ContentLibrary {
  /** 读过哪些文件、列过哪些目录。检查工具据此判断一处改动影响不影响某个场景。 */
  readonly used = { files: new Set<string>(), listings: new Set<string>() };
  private readonly files: ReadonlyMap<string, unknown>;

  constructor(files: ReadonlyMap<string, unknown>) {
    this.files = files;
  }

  /** 读取并校验。出错时说清是哪个文件的哪个字段。 */
  load<S extends z.ZodType>(path: string, schema: S): z.output<S> {
    this.used.files.add(path);
    const data = this.peek(path);
    if (data === undefined) throw new Error(`找不到配置 content/${path}.json`);
    const result = schema.safeParse(data);
    if (!result.success) throw new Error(`content/${path}.json 有问题\n${z.prettifyError(result.error)}`);
    return result.data;
  }

  /** 没校验过的原始内容，给工具用；不算读过。 */
  peek(path: string): unknown {
    return this.files.get(path);
  }

  /** 列出某个目录下的全部配置，如 `materials/`。 */
  list(prefix: string): string[] {
    this.used.listings.add(prefix);
    return [...this.files.keys()].filter((path) => path.startsWith(prefix)).sort();
  }
}
