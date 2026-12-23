import type { ContentLibrary, Engine } from '#engine';
import { CreatureExhibit, listExhibits, showExhibit, viewExhibit } from '../plugins/creatures/index.ts';
import type { AppOptions } from './options.ts';
import { titleOf } from './sceneTitle.ts';
import { reopen, type Session } from './session.ts';
import { GalleryPanel } from './ui/galleryPanel.ts';
import type { ViewInput } from './view/input.ts';
import { FRONT_ORBIT, turnOrbit } from './view/orbit.ts';
import { WeatherControl } from './weatherControl.ts';

/** 场景里摆了展台，就是来看怪的。 */
export function hasGallery({ world }: Engine): boolean {
  return [...world.query(CreatureExhibit)].length > 0;
}

/** 在展台上看怪：挑一只、挑一个动作，绕着看。 */
export function openGallery(
  engine: Engine,
  content: ContentLibrary,
  input: ViewInput,
  options: AppOptions,
): Session {
  const { world } = engine;
  const creatures = listExhibits(content);
  const weather = new WeatherControl(engine);
  weather.seek(options.weatherTime ?? engine.shots[engine.defaultShot].weatherTime);
  let creature =
    creatures.find(({ id }) => id === options.creature) ??
    creatures.find(({ scene }) => scene === options.scene) ??
    creatures[0];
  let orbit = FRONT_ORBIT;

  const selectItem = (label: string): void => {
    const item = creature.items.find((candidate) => candidate.label === label);
    if (!item) return;
    showExhibit(world, item.exhibit);
    panel.selectedItem = label;
  };
  const selectCreature = (id: string): void => {
    const chosen = creatures.find((candidate) => candidate.id === id) ?? creature;
    // 要抓着拱、挂着梁的怪有自己的场景
    if (chosen.scene !== options.scene)
      return reopen({ scene: chosen.scene, creature: id, weather: undefined });
    creature = chosen;
    orbit = FRONT_ORBIT;
    panel.show(creature);
    selectItem(creature.items[0].label);
  };
  const panel = new GalleryPanel(creatures, engine.weather, weather, options.quality, {
    selectCreature,
    selectItem,
    setQuality: (quality) => reopen({ quality, creature: creature.id, weather: weather.phase.toFixed(1) }),
    home: {
      title: titleOf(content, options.from),
      leave: () => reopen({ scene: options.from, from: undefined, creature: undefined, weather: undefined }),
    },
  });
  selectCreature(creature.id);

  const digits = creatures.map(({ id }, i) => [`Digit${i + 1}`, () => selectCreature(id)] as const);
  return {
    shortcuts: {
      ...Object.fromEntries(digits),
      KeyH: () => panel.toggle(),
      Space: () => weather.toggle(),
    },
    update() {
      const { turn, zoomBy } = input.take();
      orbit = turnOrbit(orbit, turn, zoomBy);
      const { height, distance } = creature.view;
      const closer = { ...creature, view: { height, distance: distance / orbit.zoom } };
      engine.camera = { ...engine.camera, ...viewExhibit(world, closer, orbit) };
      weather.update();
    },
    refresh: () => panel.refresh(),
  };
}
