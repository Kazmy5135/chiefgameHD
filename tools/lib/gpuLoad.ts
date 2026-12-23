import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** 量耗时的这段时间里，显卡受没受干扰。 */
export interface GpuLoad {
  /** 最低的核心频率，MHz。显卡闲着会降频，同样的活就显得更慢。 */
  readonly clock: number;
  /** 自己的浏览器以外，占用最多的程序。 */
  readonly rival: { readonly name: string; readonly percent: number };
}

/**
 * 各程序占真显卡的百分比，每行「占用 进程名」，从大到小。
 * 软件渲染也算一块显卡，但它只有 3D 一种引擎，靠有没有拷贝引擎分开。
 */
const LIST_USERS = `
$samples = (Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval 2).CounterSamples |
  Where-Object InstanceName -match 'pid_(\\d+)_luid_(\\w+)_phys_\\d+_eng_\\d+_engtype_(\\w+)' |
  ForEach-Object {
    $null = $_.InstanceName -match 'pid_(\\d+)_luid_(\\w+)_phys_\\d+_eng_\\d+_engtype_(\\w+)'
    [pscustomobject]@{ Process = $Matches[1]; Luid = $Matches[2]; Engine = $Matches[3]; Percent = $_.CookedValue }
  }
$real = ($samples | Where-Object Engine -eq 'copy').Luid | Select-Object -Unique
$samples | Where-Object { $_.Engine -eq '3d' -and $real -contains $_.Luid } | Group-Object Process |
  ForEach-Object {
    $percent = ($_.Group | Measure-Object Percent -Sum).Sum
    $name = (Get-Process -Id $_.Name -ErrorAction SilentlyContinue).ProcessName
    [pscustomobject]@{ Percent = $percent; Name = $name }
  } | Sort-Object Percent -Descending | ForEach-Object { '{0:F1} {1}' -f $_.Percent, $_.Name }
`;

/** 做 work 的同时看着显卡。 */
export async function watchGpu<T>(work: () => Promise<T>): Promise<{ result: T; load: GpuLoad }> {
  const clocks = watchClock();
  const users = listUsers();
  try {
    const result = await work();
    return { result, load: { clock: Math.min(...clocks.values), rival: findRival(await users) } };
  } finally {
    clocks.stop();
  }
}

function watchClock(): { readonly values: number[]; stop(): void } {
  const values: number[] = [];
  const query = ['--query-gpu=clocks.gr', '--format=csv,noheader,nounits', '-lms', '250'];
  const child = spawn('nvidia-smi', query, { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    for (const line of text.split('\n')) if (line.trim()) values.push(Number(line));
  });
  return { values, stop: () => child.kill() };
}

async function listUsers(): Promise<GpuLoad['rival'][]> {
  const { stdout } = await run('powershell', ['-NoProfile', '-Command', LIST_USERS]);
  return stdout
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [percent, ...name] = line.trim().split(' ');
      return { percent: Number(percent), name: name.join(' ') };
    });
}

/** 占得最多的 chrome 是正在量的这一个；人开着的 Chrome 会排在后面。 */
function findRival(users: readonly GpuLoad['rival'][]): GpuLoad['rival'] {
  const own = users.find(({ name }) => name === 'chrome');
  return users.find((user) => user !== own) ?? { name: '没有', percent: 0 };
}
