# Screen test: booby-trapped text

Fills the app's starting database with names, notes and numbers that contain HTML tricks
(`"><img onerror>` and `' onfocus='`), opens the app in a simulated browser, goes through every tab,
opens items and presses their buttons, and reports any place where the trick turned into a real element.

    npm install jsdom fake-indexeddb      # once (same as tests/sync)
    python3 mkxss.py      && node xss.js  # double-quote trick
    python3 mkxss.py sq   && node xss.js  # single-quote trick

"HITS []" means nothing got through. It does not cover forms filled by hand, Purchases (empty in this data),
Tally screens or printing.

# Screen test: damaged records

`fuzz.js` puts 150 phone entries of every kind, plus quotes, invoices, payments and people records, with missing,
wrong-type and nonsense fields into the app, then opens every tab and the first items. Lines starting `UNCAUGHT` or
`WINERR` are screens that failed to open. `console:` lines are problems the app caught and noted, which is fine.

    python3 mkxss.py && SEED=1 node fuzz.js      # NODATA=1 also leaves out the entries' data part; N=300 for more
