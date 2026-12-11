# Screen test: booby-trapped text

Fills the app's starting database with names, notes and numbers that contain HTML tricks
(`"><img onerror>` and `' onfocus='`), opens the app in a simulated browser, goes through every tab,
opens items and presses their buttons, and reports any place where the trick turned into a real element.

    npm install jsdom fake-indexeddb      # once (same as tests/sync)
    python3 mkxss.py      && node xss.js  # double-quote trick
    python3 mkxss.py sq   && node xss.js  # single-quote trick

"HITS []" means nothing got through. It does not cover forms filled by hand, Purchases (empty in this data),
Tally screens or printing.
