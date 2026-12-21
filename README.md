# MiniAnnapolis ✨

A living, gamified cartoon city for planning my life and growing my dream life.
Every building is part of my life; every resident is a mini Anna.

**→ Read [SPEC.md](SPEC.md) for the full vision, buildings, roadmap and decisions.**

## Run it

```bash
npm install
npm run dev            # server (:8787) + city in the browser (:5173)
npm run dev:desktop    # server + the Mac app window (Tauri)
```

- **City**: open http://localhost:5173. Drag to explore, scroll or pinch to zoom, tap a building.
- **Phone (Pocket MA)**: with `npm run dev` running, open the "Network" URL Vite prints (e.g. `http://192.168.x.x:5173`) on your iPhone on the same Wi-Fi, then Share → *Add to Home Screen*.
- **Test day/night**: add `?hour=22` (or any hour) to the URL.

## Layout

```
apps/web       React + PixiJS city, Pocket MA phone layout, PWA
apps/server    Hono API + SQLite (node:sqlite), scheduled jobs later
apps/desktop   Tauri wrapper for the Mac app
packages/shared  Building registry and shared types
```

Requirements: Node 23+, Rust (for the desktop app).
