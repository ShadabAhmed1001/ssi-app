<?php
// The hub (piece 4, 11-Dec-2026): the server keeps each factory's documents and base data in place of OneDrive.
// Phones keep their own calculations (the app's engine); the server decides who may send what, and removes money
// from everything it sends to a person who is not ticked for it, so their phone never holds those numbers.
declare(strict_types=1);

const SYNC_COLS = ['entries', 'invoices', 'invset', 'quotes', 'payments', 'audits', 'people', 'runs'];

// which section each kind of entry belongs to (entries.type); anything not listed is the owner's only
const ENTRY_SECTION = [
    'stage' => 'lots', 'stage_add' => 'lots', 'new_lot' => 'lots', 'lot_move' => 'lots', 'page_new' => 'lots', 'route_set' => 'lots',
    'archive' => 'lots', 'lot_delete' => 'lots', 'part_ahead' => 'lots', 'lot_balance' => 'lots', 'lot_return' => 'lots', 'lot_edit' => 'lots',
    'no_finish' => 'lots', 'late_move' => 'lots', 'rework' => 'lots', 'rework_use' => 'lots', 'rework_done' => 'lots', 'rework_merge' => 'lots', 'rework_void' => 'lots',
    'delivery' => 'dispatch', 'delivery_void' => 'dispatch', 'return_sale' => 'dispatch',
    'recipe' => 'recipes', 'recipe_delete' => 'recipes', 'dye' => 'recipes', 'mach_add' => 'recipes', 'mach_edit' => 'recipes', 'mach_delete' => 'recipes',
    'skins' => 'skins', 'skins_back' => 'skins',
    'purchase' => 'purchases', 'purchase_close' => 'purchases', 'purchase_delete' => 'purchases', 'purchase_edit' => 'purchases',
    'purchase_split' => 'purchases', 'purchase_merge' => 'purchases', 'purchase_decision' => 'purchases', 'pur_bill' => 'purchases',
    'sup_party' => 'purchases', 'chem_purchase' => 'purchases',
    'chem' => 'chemicals', 'chem_adjust' => 'chemicals', 'chem_readjust' => 'chemicals', 'chem_undo' => 'chemicals', 'chem_add' => 'chemicals',
    'chem_edit' => 'chemicals', 'chem_rename' => 'chemicals', 'chem_delete' => 'chemicals', 'chem_void' => 'chemicals', 'chem_alias' => 'chemicals',
    'chem_dye' => 'chemicals', 'audit' => 'chemicals', 'count' => 'chemicals',
    'order' => 'orders', 'order_edit' => 'orders', 'order_close' => 'orders', 'order_short' => 'orders', 'po_link' => 'orders', 'po_share' => 'orders',
    'po_unlink' => 'orders', 'po_item_delete' => 'orders', 'po_delete' => 'orders',
];
const ENTRY_TALLY = ['tally_delete' => 'delete'];            // entries that act in Tally need the Tally tick instead
const COL_SECTION = ['invoices' => 'dispatch', 'invset' => 'dispatch', 'quotes' => 'dispatch', 'payments' => 'dispatch', 'audits' => 'chemicals', 'runs' => 'lots'];
const COL_MONEY = ['payments' => 'ledgers'];                 // a whole collection that is money: not sent at all without the tick

// money: a key (in documents) or a column (in the base data) whose name matches is removed for people without that tick
const MONEY_KEYS = [
    'rates' => '/^(rate|rates|price|prices|rate_basis|unit_rate|unitprice|unit_price|[a-z_]*_rate|rate_[a-z_]*|[a-z_]*_price)$/i',   // unitprice, *_price added 12-Dec-2026
    'invoice_amounts' => '/^(amount|amounts|amt|total|totals|taxable|tax|taxes|cgst|sgst|igst|gst_amt|round|round_?off|roundoff|freight|grand_?total|[a-z_]*_amount|[a-z_]*_amt|[a-z_]*_value|payload|xml|disc|discount|packing|sampling|value)$/i',   // disc … sampling: invoice charges; value: sqft × rate (12-Dec-2026)
    'costs' => '/(cost|^value_short$|^value_excess$|^variance_value$)/i',
    'lot_profit' => '/(profit|margin)/i',
    'pay' => '/^(wage|wages|salary|pay|advance|advances|[a-z_]*_wage|[a-z_]*_pay)$/i',
    'ledgers' => '/^(dr|cr|ob|cb|bal|balance|balances|opening|closing|outstanding|paid)$/i',
];
// base-data columns whose names look like money but are not: the app's settings tables keep every setting in a column called
// value (12-Dec-2026: "value" became a money name for invoices, which emptied staff phones' settings). Secrets in them are deleted below.
const BASE_NOT_MONEY = ['app_settings' => ['value' => 1], 'chem_settings' => ['value' => 1]];
// base-data columns that are money although their names don't say so
const MONEY_COLUMNS = [
    'machinery' => ['cow' => 'costs', 'calf' => 'costs', 'buff' => 'costs', 'goat' => 'costs'],
    'app_tally' => ['payload' => 'invoice_amounts', 'total' => 'invoice_amounts'],
    'lot_rework_cost' => ['amount' => 'costs'],
];
// money packed inside a text: entry lines l1, l2, … are fields joined by ~^~ (the app's own format); field number => tick
const PACKED_ENTRY = [
    'order' => [2 => 'rates', 4 => 'invoice_amounts'],                 // item, qty, rate, hsn, amount
    'chem_purchase' => [2 => 'rates', 3 => 'rates'],                   // name, qty, rate, discount, gst
    'rework_use' => [4 => 'rates', 5 => 'costs'],                      // kind, item, qty, unit, rate, amount, note
    'audit' => [2 => 'rates', 10 => 'costs'],                          // name, pack, rate, book, late, full, loose, recv, counted, diff, value, …
];
// base-data texts: lines joined by ~^~, fields by |
const PACKED_COLUMNS = [
    'tally_purchases' => ['lines' => [2 => 'rates', 3 => 'rates', 4 => 'invoice_amounts']],
    'tally_sale_bills' => ['lines' => [2 => 'rates', 3 => 'rates', 4 => 'invoice_amounts'], 'ledgers' => [1 => 'invoice_amounts']],
    'tally_sales' => ['lines' => [2 => 'rates', 3 => 'rates', 4 => 'invoice_amounts'], 'ledgers' => [1 => 'invoice_amounts']],
];
function packed_blank(string $txt, array $rule, array $hidden, string $sep, ?string $sub = null): string {
    $f = function (string $one) use ($rule, $hidden, $sep): string {
        $p = explode($sep, $one);
        foreach ($rule as $i => $m) if (isset($p[$i]) && in_array($m, $hidden, true)) $p[$i] = '';
        return implode($sep, $p);
    };
    return $sub === null ? $f($txt) : implode($sub, array_map($f, explode($sub, $txt)));
}
// entry lines: blank the hidden fields (strip) or put back the stored ones (keep)
function packed_entry(array $doc, array $hidden, ?array $old = null): array {
    $rule = PACKED_ENTRY[$doc['type'] ?? ''] ?? null;
    if (!$rule || !$hidden || !isset($doc['data']) || !is_array($doc['data'])) return $doc;
    foreach ($doc['data'] as $k => $v) {
        if (!is_string($k) || !preg_match('/^l\d+$/', $k) || !is_string($v)) continue;
        if ($old === null) { $doc['data'][$k] = packed_blank($v, $rule, $hidden, '~^~'); continue; }
        $was = $old['data'][$k] ?? null; if (!is_string($was)) continue;
        $n = explode('~^~', $v); $o = explode('~^~', $was);
        foreach ($rule as $i => $m) if (in_array($m, $hidden, true) && isset($o[$i])) $n[$i] = $o[$i];
        $doc['data'][$k] = implode('~^~', $n);
    }
    return $doc;
}
// what a person receives of a record, and what is stored when they change one
function strip_doc(string $col, $d, array $hidden) { if ($col === 'entries' && is_array($d)) $d = packed_entry($d, $hidden); return strip_money($d, $hidden); }
function keep_doc(string $col, $new, $old, array $hidden, bool $owner = true) {
    $new = keep_money($new, $old, $hidden);
    // (12-Dec-2026) a copy from a phone that was sent the record without some money (the tick came later, or it never had it) lacks those keys:
    // that never erases the stored money. Only the owner removes money from a record.
    if (!$owner) $new = keep_money_absent($new, $old);
    if ($col === 'entries' && is_array($new) && is_array($old) && ($new['type'] ?? '') === ($old['type'] ?? '')) $new = packed_entry($new, $hidden, $old);
    return $new;
}

// the money ticks this person lacks (empty for the owner); also the name of their stripped copy
function money_hidden(array $u): array {
    if (!empty($u['is_owner'])) return [];
    $have = perms_of($u)['money']; return array_values(array_diff(array_keys(MONEY_KEYS), $have));
}
function key_is_money(string $k, array $hidden): bool {
    foreach ($hidden as $m) if (preg_match(MONEY_KEYS[$m], $k)) return true;
    return false;
}
// a document's data with the hidden money removed, at any depth
function strip_money($v, array $hidden) {
    if (!$hidden || !is_array($v)) return $v;
    $o = [];
    foreach ($v as $k => $x) { if (is_string($k) && key_is_money($k, $hidden)) continue; $o[$k] = strip_money($x, $hidden); }
    return $o;
}
// when a person without a money tick changes a document, the money they could not see is kept from the stored copy
function keep_money($new, $old, array $hidden) {
    if (!$hidden || !is_array($new) || !is_array($old)) return $new;
    foreach ($old as $k => $x) {
        if (is_string($k) && key_is_money($k, $hidden)) $new[$k] = $x;
        elseif (isset($new[$k]) && is_array($new[$k]) && is_array($x)) $new[$k] = keep_money($new[$k], $x, $hidden);
    }
    return $new;
}

// money keys the stored copy has and the new copy lacks are put back (at any depth)
function keep_money_absent($new, $old) {
    if (!is_array($new) || !is_array($old)) return $new;
    foreach ($old as $k => $x) {
        if (is_string($k) && !array_key_exists($k, $new) && key_is_money($k, array_keys(MONEY_KEYS))) $new[$k] = $x;
        elseif (isset($new[$k]) && is_array($new[$k]) && is_array($x)) $new[$k] = keep_money_absent($new[$k], $x);
    }
    return $new;
}
function entry_rule(array $data): array {          // [section or null, tally tick or null]
    $t = (string)($data['type'] ?? '');
    if (isset(ENTRY_TALLY[$t])) return [null, ENTRY_TALLY[$t]];
    return [ENTRY_SECTION[$t] ?? null, null];
}
function act_of(string $type, bool $exists, bool $delete): string {
    if ($delete || preg_match('/(_delete|_void|_undo)$/', $type)) return 'delete';
    if ($exists || preg_match('/(_edit|_rename|_readjust|_close|_short|_unlink)$/', $type)) return 'edit';
    return 'add';
}
// may this person see this document at all (pull)
function may_see(array $u, string $col, ?array $data): bool {
    if (!empty($u['is_owner'])) return true;
    if (isset(COL_MONEY[$col]) && !sees_money($u, COL_MONEY[$col])) return false;
    if ($col === 'entries') {   // every phone replays every entry so its records stay whole; money is removed from them
        return true;
    }
    if ($col === 'people') return true;
    return isset(COL_SECTION[$col]) && can($u, COL_SECTION[$col], 'view');
}
// may this person send this change (push); null = yes, else the reason
function own_people_ids(array $u): array {
    $o = [];
    if (!empty($u['ms_sub'])) $o[] = 'ms_' . substr((string)$u['ms_sub'], strpos((string)$u['ms_sub'], ':') + 1);
    if (!empty($u['dev_sub'])) $o[] = 'dev_' . preg_replace('/[^A-Za-z0-9_.:\-]/', '', (string)$u['dev_sub']);
    $o[] = 'hl_' . (int)$u['id'];   // (12-Dec-2026) records kept on the server: a phone with no Microsoft sign-in names itself after the Hidelogic person
    return $o;
}
function may_change(array $u, string $col, array $data, ?array $old, bool $delete, string $id = ''): ?string {
    if (!empty($u['is_owner'])) return null;
    // (12-Dec-2026) a person's name record is theirs alone: the app names it after their Microsoft account (ms_<object id>)
    if ($col === 'people') return ($old && (int)$old['made_by'] !== (int)$u['id']) || !in_array($id, own_people_ids($u), true) ? 'Only your own name can be changed' : null;
    $live = $old && $old['data'] !== null;
    if ($col === 'entries') {
        $was = $live ? (json_decode((string)$old['data'], true) ?: []) : null;
        // a change must be allowed for what the entry was and for what it becomes; a delete for what it was
        foreach (array_filter([$delete ? null : $data, $was], 'is_array') as $d) {
            [$sec, $tally] = entry_rule($d);
            if ($tally) { if (!can_tally($u, $tally)) return 'You may not do this in Tally'; }
            elseif (!$sec) return 'Only the owner can send this kind of entry';
            else { $act = act_of((string)($d['type'] ?? ''), $live, $delete); if (!can($u, $sec, $act)) return 'You may not ' . $act . ' in ' . SECTIONS[$sec]; }
        }
    } else {
        $sec = COL_SECTION[$col] ?? null; if (!$sec) return 'Only the owner can change this';
        if (isset(COL_MONEY[$col]) && !sees_money($u, COL_MONEY[$col])) return 'You may not change money records';
        $act = $delete ? 'delete' : ($live ? 'edit' : 'add'); if (!can($u, $sec, $act)) return 'You may not ' . $act . ' in ' . SECTIONS[$sec];
    }
    // (12-Dec-2026) also a deleted record: someone limited to their own entries could bring back another person's deleted entry with new content
    if ($old && perms_of($u)['own_only'] && (int)$old['made_by'] !== (int)$u['id']) return 'You can change only the entries you made';
    return null;
}

function strip_money_new(string $col, $new, $old, array $hidden) {
    if (!is_array($new)) return $new;
    if ($old === null) return strip_doc($col, $new, $hidden);
    foreach ($new as $k => $x) {
        if (is_string($k) && key_is_money($k, $hidden) && !(is_array($old) && array_key_exists($k, $old))) unset($new[$k]);
        elseif (is_array($x)) $new[$k] = strip_money_new($col, $x, is_array($old) && isset($old[$k]) && is_array($old[$k]) ? $old[$k] : [], $hidden);
    }
    return $new;
}
function next_rev(int $fid): int {
    q('INSERT INTO doc_revs (factory_id, rev) VALUES (?, 1) ON DUPLICATE KEY UPDATE rev = LAST_INSERT_ID(rev + 1)', [$fid]);
    $id = (int)db()->lastInsertId(); return $id > 0 ? $id : 1;
}
function col_in($c): string { if (!is_string($c) || !in_array($c, SYNC_COLS, true)) fail('Unknown kind of record: ' . (is_string($c) ? $c : '?')); return $c; }
function docid_in($i): string { if (!is_string($i) || !preg_match('/^[A-Za-z0-9_.:\-]{1,80}$/', $i)) fail('Bad record id'); return $i; }

// one change from a phone: added, changed or deleted. Same data sent again changes nothing (a resend is harmless).
// $base (12-Dec-2026, records kept on the server): the version of the record the phone last had. When someone else changed it since,
// the newer of the two copies wins (by the time each phone stamped it, as with OneDrive); the copy that lost is kept in the history and
// the phone is sent the winner. Shared invoice settings (invset) are always sent back to be joined on the phone.
// Every version written is kept in doc_hist, so a change or a delete can be undone by the owner.
function push_one(array $u, string $col, string $id, ?array $data, bool $delete, bool $import = false, ?int $base = null, string $kind = ''): array {
    $fid = (int)$u['factory_id'];
    $old = row('SELECT * FROM docs WHERE factory_id=? AND col=? AND id=? FOR UPDATE', [$fid, $col, $id]);
    if ($delete && (!$old || $old['data'] === null)) return ['ok' => true, 'same' => true, 'rev' => $old ? (int)$old['rev'] : 0];
    if (!$import && ($why = may_change($u, $col, $delete ? [] : ($data ?? []), $old, $delete, $id))) return ['error' => $why];
    $hidden = $import ? [] : money_hidden($u);
    if (!$delete) {
        if ($old && $old['data'] !== null) $data = keep_doc($col, $data, jdoc($old['data']), $hidden, $import || !empty($u['is_owner']));
        // (12-Dec-2026) money a person may not see, they may not set either (a new record, or a money key the stored copy did not have)
        if ($hidden) $data = strip_money_new($col, $data, $old && $old['data'] !== null ? jdoc($old['data']) : null, $hidden);
        $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (strlen($json) > 500000) return ['error' => 'This record is too big'];
        if ($old && $old['data'] === $json) return ['ok' => true, 'same' => true, 'rev' => (int)$old['rev']];
        // (12-Dec-2026) the same record, only stored before in the shape PHP had lost ({} kept as []): put right, with no new version in the history
        $repair = $old && $old['data'] !== null && json_encode(json_decode((string)$old['data'], true)) === json_encode(json_decode($json, true));
    } else { $json = null; $repair = false; }
    // someone else changed (or deleted) the record after this phone last had it
    if ($base !== null && $old && (int)$old['rev'] !== $base && !$delete) {
        $stored = $old['data'] === null ? null : jdoc($old['data']);
        $theirs = is_array($stored) ? (string)($stored['_at'] ?? '') : '';
        if ($col === 'invset' && $stored !== null) return ['conflict' => true, 'join' => true, 'rev' => (int)$old['rev'], 'data' => strip_doc($col, $stored, $hidden)];
        if ($stored === null || strcmp($theirs, (string)($data['_at'] ?? '')) > 0) {
            hist_add($fid, $col, $id, $json, 'lost', 0, (int)$u['id']);
            return ['conflict' => true, 'rev' => (int)$old['rev'], 'data' => $stored === null ? null : strip_doc($col, $stored, $hidden)];
        }
    }
    $rev = next_rev($fid);
    if ($old) q('UPDATE docs SET data=?, changed_by=?, rev=?, changed_at=? WHERE factory_id=? AND col=? AND id=?', [$json, $u['id'], $rev, now(), $fid, $col, $id]);
    else q('INSERT INTO docs (factory_id, col, id, data, made_by, changed_by, rev, changed_at) VALUES (?,?,?,?,?,?,?,?)', [$fid, $col, $id, $json, $import ? null : $u['id'], $u['id'], $rev, now()]);
    // the history: the copy from before history was kept goes in first, so the first change made since can be undone too
    if ($old && !row('SELECT id FROM doc_hist WHERE factory_id=? AND col=? AND doc_id=? LIMIT 1', [$fid, $col, $id]))
        q('INSERT INTO doc_hist (factory_id, col, doc_id, data, kind, rev, by_user, at) VALUES (?,?,?,?,?,?,?,?)', [$fid, $col, $id, $old['data'], 'before', (int)$old['rev'], $old['changed_by'], $old['changed_at']]);
    if (!$repair) hist_add($fid, $col, $id, $json, $kind ?: ($delete ? 'delete' : ($old && $old['data'] !== null ? 'edit' : 'add')), $rev, (int)$u['id']);
    return ['ok' => true, 'rev' => $rev];
}
function hist_add(int $fid, string $col, string $id, ?string $json, string $kind, int $rev, ?int $by): void {
    q('INSERT INTO doc_hist (factory_id, col, doc_id, data, kind, rev, by_user, at) VALUES (?,?,?,?,?,?,?,?)', [$fid, $col, $id, $json, $kind, $rev, $by, now()]);
}
// a few words that say which record this is, for the owner's history page (never shown to staff)
const COL_WORDS = ['entries' => 'Entry', 'invoices' => 'Invoice', 'invset' => 'Invoice settings', 'quotes' => 'Quote', 'payments' => 'Payment', 'audits' => 'Stock count', 'people' => 'Name', 'runs' => 'Run'];
function doc_label(string $col, ?array $d): string {
    $w = [COL_WORDS[$col] ?? $col];
    if (is_array($d)) {
        if (isset($d['type']) && is_string($d['type'])) $w[] = str_replace('_', ' ', $d['type']);
        foreach (['lot_no', 'vno', 'tally_no', 'temp', 'po_no', 'party', 'customer', 'name', 'item', 'chem', 'process'] as $k)
            if (isset($d[$k]) && (is_string($d[$k]) || is_int($d[$k])) && (string)$d[$k] !== '') $w[] = mb_substr((string)$d[$k], 0, 40);
        if (isset($d['data']) && is_array($d['data'])) foreach (['lot_no', 'name', 'item', 'party'] as $k) if (isset($d['data'][$k]) && is_string($d['data'][$k]) && $d['data'][$k] !== '') { $w[] = mb_substr($d['data'][$k], 0, 40); break; }
        $dt = $d['date'] ?? ($d['created_at'] ?? null); if (is_string($dt) && $dt !== '') $w[] = substr($dt, 0, 10);
    }
    return implode(' · ', array_slice(array_values(array_unique($w)), 0, 6));
}
// what changed between two versions, as "key: old → new" lines (top-level keys; long values shortened)
function doc_diff(?array $a, ?array $b): array {
    if ($a === null || $b === null) return [];
    $out = []; $sh = function ($v) { $t = is_scalar($v) || $v === null ? var_export($v, true) : json_encode($v, JSON_UNESCAPED_UNICODE); $t = trim((string)$t, "'"); return mb_strlen($t) > 60 ? mb_substr($t, 0, 57) . '…' : $t; };
    foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
        if (in_array($k, ['_at', '_by'], true)) continue;
        $x = $a[$k] ?? null; $y = $b[$k] ?? null; if ($x === $y || json_encode($x) === json_encode($y)) continue;
        $out[] = $k . ': ' . $sh($x) . ' → ' . $sh($y); if (count($out) >= 8) { $out[] = '…'; break; }
    }
    return $out;
}

// ---------------------------------------------------------------- base data
function data_dir(int $fid): string {
    $root = cfg()['data_dir'] ?? null;
    if (!$root) {   // in the hosting account's home, outside every web folder (next to hidelogic-private); else next to the app, locked
        $p = __DIR__; for ($i = 0; $i < 8; $i++) { $p = dirname($p); if (basename($p) === 'domains') { $root = dirname($p) . '/hidelogic-data'; break; } }
        if (!$root) { $root = dirname(__DIR__) . '/data'; if (!is_dir($root)) @mkdir($root, 0700, true); if (!is_file("$root/.htaccess")) @file_put_contents("$root/.htaccess", "Require all denied\n"); }
    }
    $d = rtrim($root, '/') . '/f' . $fid; if (!is_dir($d)) @mkdir($d, 0700, true);
    if (!is_dir($d)) fail('The server cannot store files. Check data_dir in the config.', 500);
    return $d;
}
// (12-Dec-2026) the file opens as SQLite, passes SQLite's own check and has at least one table
function base_file_ok(string $f): bool {
    if (!class_exists('PDO') || !in_array('sqlite', PDO::getAvailableDrivers(), true)) return true;   // can't check here: taken as before
    try {
        $s = new PDO('sqlite:' . $f, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        if ((string)$s->query('PRAGMA quick_check')->fetchColumn() !== 'ok') return false;
        return (int)$s->query("SELECT COUNT(*) FROM sqlite_master WHERE type='table'")->fetchColumn() > 0;
    } catch (Throwable $e) { return false; } finally { $s = null; }
}
// (12-Dec-2026) the owner's phone sends a new base after each daily tidy-up: only the newest $keep files (and their staff copies) stay on disk
function bases_trim(int $fid, int $keep): void {
    $dir = data_dir($fid);
    foreach (rows('SELECT id, name, sha256 FROM bases WHERE factory_id=? AND is_current=0 ORDER BY id DESC LIMIT 1000 OFFSET ' . max(0, $keep - 1), [$fid]) as $b) {
        if (preg_match('/^base-[0-9A-Za-z.-]+\.sqlite$/', $b['name'])) @unlink($dir . '/' . $b['name']);
        foreach (glob($dir . '/strip-' . substr($b['sha256'], 0, 16) . '-*.sqlite') ?: [] as $f) @unlink($f);
        q('DELETE FROM bases WHERE id=?', [$b['id']]);
    }
}
function base_current(int $fid): ?array { return row('SELECT * FROM bases WHERE factory_id=? AND is_current=1 ORDER BY id DESC LIMIT 1', [$fid]); }
// a copy of the base data with this person's hidden money emptied (made once per base and set of ticks, then reused)
function base_for(array $u, array $b): string {
    $dir = data_dir((int)$u['factory_id']); $src = $dir . '/' . $b['name'];
    if (!is_file($src)) fail('The base data file is missing on the server', 500);
    $hidden = money_hidden($u);
    if (!$hidden && !empty($u['is_owner'])) return $src;
    // (12-Dec-2026) the name carries the rules too: when a server update hides more, the old stripped copy is not handed out again
    $out = $dir . '/strip-' . substr($b['sha256'], 0, 16) . '-' . md5(implode(',', $hidden) . '|' . (empty($u['is_owner']) ? 'staff' : 'owner') . '|' . json_encode([MONEY_KEYS, MONEY_COLUMNS, PACKED_COLUMNS, 'settings-2'])) . '.sqlite';
    if (is_file($out)) return $out;
    if (!class_exists('PDO') || !in_array('sqlite', PDO::getAvailableDrivers(), true)) fail('The server has no SQLite support (pdo_sqlite)', 500);
    $tmp = $out . '.' . bin2hex(random_bytes(4)); copy($src, $tmp);
    $s = new PDO('sqlite:' . $tmp, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    foreach ($s->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN) as $t) {
        $qt = '"' . str_replace('"', '""', $t) . '"'; $set = [];
        foreach ($s->query("PRAGMA table_info($qt)")->fetchAll(PDO::FETCH_ASSOC) as $c) {
            $cn = (string)$c['name']; $m = MONEY_COLUMNS[$t][$cn] ?? null;
            if (!isset(BASE_NOT_MONEY[$t][$cn]) && (($m && in_array($m, $hidden, true)) || key_is_money($cn, $hidden))) $set[] = '"' . str_replace('"', '""', $cn) . '"=NULL';
        }
        if ($set) $s->exec("UPDATE $qt SET " . implode(', ', $set));
        foreach (PACKED_COLUMNS[$t] ?? [] as $cn => $rule) {   // money inside packed texts (Tally lines)
            if (!array_intersect($rule, $hidden)) continue;
            $has = array_column($s->query("PRAGMA table_info($qt)")->fetchAll(PDO::FETCH_ASSOC), 'name'); if (!in_array($cn, $has, true)) continue;
            $qc = '"' . str_replace('"', '""', $cn) . '"'; $up = $s->prepare("UPDATE $qt SET $qc=? WHERE rowid=?");
            foreach ($s->query("SELECT rowid, $qc FROM $qt WHERE $qc IS NOT NULL AND $qc<>''")->fetchAll(PDO::FETCH_NUM) as [$rid, $txt])
                $up->execute([packed_blank((string)$txt, $rule, $hidden, '|', '~^~'), $rid]);
        }
    }
    // never for staff: the old app's admin password and the like
    if ($s->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_settings'")->fetch()) $s->exec("DELETE FROM app_settings WHERE key LIKE '%pw%' OR key LIKE '%pass%' OR key LIKE '%secret%' OR key LIKE '%key%' OR key LIKE '%token%' OR key LIKE '%auth%' OR key LIKE '%cred%' OR key LIKE '%hash%'");
    $s = null;
    $db = new PDO('sqlite:' . $tmp); $db->exec('VACUUM'); $db = null;   // no old money left in free pages
    rename($tmp, $out); return $out;
}
