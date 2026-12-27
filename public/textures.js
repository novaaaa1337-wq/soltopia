// Runs in the background: works out the block textures, so making them never holds up the picture.
// The textures are plain pixel sums, so a stand-in that only holds pixels will do for a canvas. Every browser can run that.
const sheet = () => { let held; const g = { createImageData: (w, h) => new ImageData(w, h), putImageData: (d) => { held = d; }, getImageData: () => held }; return { getContext: () => g }; };
self.window = self; self.document = { createElement: sheet };
importScripts('items.js', 'art.js');
onmessage = (e) => {
  for (const id of e.data) {
    const d = (id === 3 ? lavaImg() : matImg(id)).getContext('2d').getImageData(0, 0, TX, TX);
    postMessage({ id, px: d.data.buffer }, [d.data.buffer]);
  }
};
