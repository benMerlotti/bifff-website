# bifff-website

Website for bifff.

The homepage is a fisheye lens onto a 360° landscape that you can click and drag to look around, finished with film grain, dithering, halation and dust so it feels like an old print.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`, which can be hosted anywhere (Vercel, Netlify, GitHub Pages).

## How it works

- **Vite + Three.js.** One full-screen shader (`src/shaders.js`) draws everything: the fisheye projection of an equirectangular panorama, the title, and the film treatment, so it all shares the same grain and dither.
- **Interaction** is in `src/main.js`: drag or swipe to look around (with inertia), scroll to widen or narrow the lens, arrow keys also work. It drifts slowly on its own when idle.
- **Swap the landscape** by replacing `public/pano/alps_field.jpg` with any 2:1 equirectangular image (around 4096×2048) and updating `PANO_URL`. The sun flare finds the brightest spot automatically.

## Credits

- Panorama: "Alps Field" by Andreas Mischok, [Poly Haven](https://polyhaven.com/a/alps_field), CC0.
- Fonts: UnifrakturMaguntia and IM Fell English (SIL Open Font License), via Fontsource.
