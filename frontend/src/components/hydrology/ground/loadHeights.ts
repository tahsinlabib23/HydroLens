import { api, ApiError } from '../../../api/client';
import { say } from '../../../i18n/localise';
import { readHeightFile, type HeightGrid } from './geotiff.ts';
import { colourRange, levelWater, paintGround, trimEdges } from './heights.ts';

export interface GroundPicture {
  grid: HeightGrid;
  water: Uint8Array;
  /** whether the map has any perfectly level water, for the legend */
  hasWater: boolean;
  colours: [number, number];
  picture: ImageData;
}

/** Fetches the heights of a place and turns them into a picture. */
export async function loadHeights(placeId: string): Promise<GroundPicture> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(say('This browser is too old to draw the height map. The numbers beside it are still right.', 'এই ব্রাউজার পুরোনো, তাই উচ্চতার মানচিত্র আঁকতে পারে না। পাশের সংখ্যাগুলো ঠিক আছে।'));
  }
  const response = await fetch(api.fileUrl.terrainRaster(placeId), { credentials: 'same-origin' });
  if (!response.ok) {
    throw new ApiError(say('The height map of this place is not on this server.', 'এই এলাকার উচ্চতার মানচিত্র এই সার্ভারে নেই।'), 'not_found', response.status);
  }
  let grid: HeightGrid;
  try {
    grid = trimEdges(await readHeightFile(await response.arrayBuffer()));
  } catch {
    throw new Error(say('The height map could not be read.', 'উচ্চতার মানচিত্র পড়া যায়নি।'));
  }
  const water = levelWater(grid);
  const colours = colourRange(grid, water);
  return { grid, water, hasWater: water.includes(1), colours, picture: paintGround(grid, water, colours) };
}
