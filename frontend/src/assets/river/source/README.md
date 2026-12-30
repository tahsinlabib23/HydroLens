# Where the plant and homestead pictures come from

`plants-trees.webp`, `plants-kash.webp`, `plants-small.webp` and `homestead.webp` (one folder up) were made for HydroLens.
Nothing in them was downloaded: the scripts here build every plant from thousands of small leaves, and the houses from
tin sheets, straw and bamboo, then photograph them under a cloudy sky. The app only loads the finished pictures; these
scripts are not part of it.

- `kit.page.js`: shapes, light and camera
- `plants.page.js`: bamboo, broad-leaved tree, palms, bananas, kash (with and without flowers), water hyacinth, grass, shrub, egrets, straw stack
- `homestead.page.js`: the houses on the high bank

To make them again, open any page of the running development server and run this in the browser console. It returns PNG
pictures as data URLs; save them and turn them into WebP (quality 84, alpha 90).

```js
const THREE = await import('/node_modules/three/build/three.module.js');
const { makeKit } = await import('/src/assets/river/source/kit.page.js');
const { makePlants } = await import('/src/assets/river/source/plants.page.js');
const { makeHomestead } = await import('/src/assets/river/source/homestead.page.js');
const kit = makeKit(THREE);
const pictures = { ...makePlants(kit), homestead: makeHomestead(kit) };
```

The order of the plants in each picture is listed in `src/components/hero/scene/plants.ts`.
