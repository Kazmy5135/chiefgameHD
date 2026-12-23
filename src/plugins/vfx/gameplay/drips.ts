import { ModelInstance, type ModelInstanceData } from '#engine';
import type { Moment, Reaction } from './reaction.ts';

/** 割下来的肉在模型里留好的滴水点，名字以它开头。 */
const SOCKET = 'socket_drip';

type Asset = ModelInstanceData['asset'];

/** 带滴水点的肉，扛着、放在地上都一路滴。 */
export class Drips implements Reaction {
  private readonly sockets = new WeakMap<Asset, readonly string[]>();

  update({ world, nozzles }: Moment): void {
    for (const [parent, { asset }] of [...world.query(ModelInstance)]) {
      for (const node of this.socketsOf(asset))
        nozzles.stream(node, 'carried_drip', 1, { position: [0, 0, 0], up: [0, -1, 0], parent, node });
    }
  }

  private socketsOf(asset: Asset): readonly string[] {
    const known = this.sockets.get(asset);
    if (known) return known;
    const found = asset.nodes.map(({ name }) => name).filter((name) => name.startsWith(SOCKET));
    this.sockets.set(asset, found);
    return found;
  }
}
