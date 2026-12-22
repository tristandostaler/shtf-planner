import { analyse, routeBetween } from '../../../shared/pictureroute.mjs';

// Reading a picture and searching it for a route takes up to a second or two, so it runs off the page's thread.
// The last picture is kept: the next leg or correction is usually on it.
let map: any = null;
self.onmessage = (e: MessageEvent) => {
  const { id, picture, mode, a, b } = e.data;
  try {
    if (picture) map = analyse(new Uint8ClampedArray(picture.data), picture.w, picture.h, picture.options);
    (self as any).postMessage({ id, roads: map.roads, ...(map.roads ? routeBetween(map, mode, a, b) : {}) });
  } catch (err: any) { (self as any).postMessage({ id, error: err?.message || 'Could not work out a route' }); }
};
