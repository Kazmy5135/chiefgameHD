import { z } from 'zod';
import { GeometryBuilder, singleNodeModel, type Plugin } from '#engine';
export const worldPlugin: Plugin = {
  name: 'world',
  setup: (context) =>
    context.modelGenerators.register('pyramid', {
      params: z.strictObject({ size: z.number() }),
      build: ({ size }) =>
        singleNodeModel('pyramid', [
          new GeometryBuilder()
            .grid(8, 1, (u, v) => {
              const a = u * Math.PI * 2;
              return {
                position: [Math.sin(a) * size * (1 - v), v * size, Math.cos(a) * size * (1 - v)],
                normal: [Math.sin(a), 0.7, Math.cos(a)],
                uv: [u, v],
              };
            })
            .build(),
        ]),
    }),
};
