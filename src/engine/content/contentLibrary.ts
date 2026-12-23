import { z } from 'zod';

/** content/ 下全部 JSON 配置。路径从 content/ 算起、不带扩展名：`scenes/test_bench`。 */
export class ContentLibrary {
  private readonly files: ReadonlyMap<string, unknown>;

  constructor(files: ReadonlyMap<string, unknown>) {
    this.files = files;
  }

  /** 读取并校验。出错时说清是哪个文件的哪个字段。 */
  load<S extends z.ZodType>(path: string, schema: S): z.output<S> {
    const data = this.files.get(path);
    if (data === undefined) throw new Error(`找不到配置 content/${path}.json`);
    const result = schema.safeParse(data);
    if (!result.success) throw new Error(`content/${path}.json 有问题\n${z.prettifyError(result.error)}`);
    return result.data;
  }

  /** 列出某个目录下的全部配置，如 `materials/`。 */
  list(prefix: string): string[] {
    return [...this.files.keys()].filter((path) => path.startsWith(prefix)).sort();
  }
}
