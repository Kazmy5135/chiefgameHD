import { z } from 'zod';
import { quat } from 'wgpu-matrix';
import { defineComponent, Interpolated, ModelInstance, Transform, type Plugin } from '#engine';
const Creature = defineComponent('Creature', z.strictObject({ speed: z.number() }));
export const creaturesPlugin: Plugin = {
  name: 'creatures',
  setup: (context) => {
    context.registerComponent(Creature);
    context.systems.add({
      name: 'creatures.behavior',
      phase: 'fixed',
      update: ({ world, weather, dt }) => {
        for (const [entity, creature, transform] of world.query(Creature, Transform)) {
          if (!world.get(entity, Interpolated))
            world.set(entity, Interpolated, { position: new Float32Array(3), rotation: new Float32Array(4) });
          if (weather.state.rain < 0.5) transform.position[0] += creature.speed * dt;
        }
      },
    });
    context.systems.add({
      name: 'creatures.chains',
      phase: 'procedural',
      update: ({ world }) => {
        for (const [, , model] of world.query(Creature, ModelInstance)) {
          const joint = model.asset.nodes.findIndex(({ name }) => name === 'joint_4');
          model.pose.rotation.set(quat.fromEuler(0, 0, 0.9, 'xyz') as Float32Array, joint * 4);
        }
      },
    });
  },
};
