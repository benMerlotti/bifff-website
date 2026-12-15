# bifff-website

Website for bifff. The homepage is the flaming BIFFF logo centered over a full-screen background photo.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`, which can be hosted anywhere (Vercel, Netlify, GitHub Pages).

## Files

- `public/images/` holds everything the site serves: `bifff-logo.gif` and `bg-cu-baby.jpg` (the background, resized to 2560px wide for the web).
- `assets/` holds full-size source files that are not served, such as the original `BG_CU_baby.png`. Export a web-sized copy into `public/images/` when you change one.
