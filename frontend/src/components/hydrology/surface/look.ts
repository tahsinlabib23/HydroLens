/** How a line is drawn, by what flows in it: rivers broad, canals thinner, drains broken. Width never says how wide the water is. */
export const lineLook = (kind: string) =>
  kind === 'river' || kind === 'tidal_channel'
    ? { stroke: '#53d5dc', width: 2.6, dash: undefined }
    : kind === 'drain' || kind === 'ditch' || kind === 'derelict_canal'
      ? { stroke: '#b7c8c6', width: 1.5, dash: '4 4' }
      : { stroke: '#d5f3f1', width: 1.9, dash: undefined };
