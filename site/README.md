# Panda download site

Static React + TypeScript site (Vite). Download buttons come from `src/data/release-manifest.json`,
which is generated from the latest published GitHub release and its actual assets
(`../scripts/release-manifest.mjs`); a platform without a verified asset shows its status instead
of a link.

```bash
cd site
npm ci
npm run dev            # http://localhost:5173
npm run build          # refreshes the manifest from the latest release, typechecks, builds dist/
npm run build:offline  # same, using the committed manifest
npx vite preview --port 4317
node scripts/site-check.mjs http://localhost:4317/   # browser checks (needs Playwright's Chromium)
```

`dist/` is plain static files with relative paths: any static host works. `.github/workflows/site.yml`
builds and checks it on every change and deploys `main` to GitHub Pages once Pages is enabled
(Settings → Pages → Source: GitHub Actions).

- Smooth scrolling: one Lenis instance driven by Motion's frame loop (`src/lib/smooth-scroll.ts`).
  Anchor links push the hash, Back works, `/#download` lands on Download. Reduced Motion uses native
  scrolling and a static version of the "See Panda" sequence.
- Layerwake components are vendored in `src/layerwake/` (see its README).
- Screenshots in `public/shots/` are captured from the real app.
