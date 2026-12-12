# Engine test: late stage moves (v274: the lot page asks, Shadab 12-Dec)

`late_stage_test.js` runs the app's own records engine in a simulated browser: two stage moves are closed into the
records by the daily tidy-up, then a phone that was offline sends an older move. The lot must stay at its newest
stage, the late move must appear in the lot's history as waiting, and the lot page must ask Keep / Go back;
both answers are tested.

    npm install jsdom fake-indexeddb   # once (same as tests/sync)
    node late_stage_test.js
