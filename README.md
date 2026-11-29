# Tollworks

*Every sound is a hammer. Make the cavern sing until the stone gives way.*

Tollworks is a mobile-first portrait incremental game built as a **TypeScript + Vite + WebGL + Web Audio PWA**, automatically deployed to GitHub Pages for instant iPhone playtesting without needing a Mac or Xcode.

- **Live Playtest Build:** `https://ajmarr04-ux.github.io/Tollworks/` (on iPhone Safari, tap **Share → Add to Home Screen** for full-screen standalone mode and persistent local saves)
- **Design Spec:** [Tollworks — iOS Incremental Game Spec.md](Tollworks%20%E2%80%94%20iOS%20Incremental%20Game%20Spec.md)
- **Architectural Decisions:** [Docs/Decisions.md](Docs/Decisions.md)

## Repository Layout

- `content/` — Single source of truth for game constants, chambers, crystals, upgrades, and discoveries JSON.
- `web/` — TypeScript + Vite + WebGL/Canvas + Web Audio PWA (`src/core/`, `src/scene/`, `src/audio/`, `src/persistence/`, `src/ui/`, `tests/`).
- `tools/render_audio.py` — Offline modal bell & crystal ping `.wav` synthesizer (C-major pentatonic).
- `.github/workflows/deploy-web.yml` — Automated Vitest + Vite build CI and GitHub Pages deployment.

## Local Development

```bash
cd web
npm install
npm run dev       # Start local dev server
npm test          # Run Vitest unit & determinism tests
npm run build     # Typecheck + production bundle
```

*(Note: The original M0/M1 native Swift/SpriteKit prototype is archived in git history at commit `938a2c0`.)*