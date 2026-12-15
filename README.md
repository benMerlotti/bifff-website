# bifff-website

Website for bifff. The homepage is the blurred bifff logo centered over a full-screen background photo, with a small nav (music → Spotify, merch → "coming soon", watch → YouTube, follow → Instagram, contact → reveals email, which copies on click) underneath.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`, which can be hosted anywhere (Vercel, Netlify, GitHub Pages).

## Files

- `public/images/` holds everything the site serves: `bifff-blur-logo.png` (the logo) and `bg-cu-baby.jpg` (the background, resized to 2560px wide for the web).
- `public/fonts/` holds the Jacquard 24 font used for the nav, with its license (`Jacquard24-OFL.txt`).
- `assets/` holds full-size source files that are not served, such as the original `BG_CU_baby.png`. Export a web-sized copy into `public/images/` when you change one.
