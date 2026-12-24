# Counters

A small habit game: counters grow through the day, logging an activity brings them down and earns XP.
Static web app, no build step, no server. Data is stored as CSV in a private GitHub repo of your own.

- Run: `python3 -m http.server 8765 --bind 127.0.0.1 --directory docs`, then open http://localhost:8765
- Test: `node --test tests/*.mjs`
- Deploy: GitHub Pages, branch `main`, folder `/docs`
- Token: fine-grained, limited to the data repo, permission *Contents: read and write*

`docs/engine.js` holds the rules, `docs/store.js` the storage, `docs/app.js` the interface.
