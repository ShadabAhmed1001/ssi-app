<?php
// Who may do what (piece 1, 10-Dec-2026). The owner ticks each person; role templates are only a starting point.
// perms JSON: { "sections": { "<section>": ["view","add","edit","delete"] }, "money": ["rates", ...], "tally": ["invoice", ...], "own_only": bool }
declare(strict_types=1);

const SECTIONS = [   // key => label. A plan or a factory can switch sections off; labels are wording settings later
    'home' => 'Home', 'orders' => 'Orders and POs', 'lots' => 'Lots and production', 'skins' => 'Skins stock',
    'purchases' => 'Purchases and bills', 'chemicals' => 'Chemicals', 'recipes' => 'Recipes and processes',
    'dispatch' => 'Dispatch and invoices', 'attendance' => 'Attendance', 'pay' => 'Wages and pay', 'reports' => 'Reports',
    'checks' => 'Data checks', 'settings' => 'Settings', 'users' => 'Users and access'];
const ACTIONS = ['view', 'add', 'edit', 'delete'];
const MONEY = ['rates' => 'Rates and prices', 'costs' => 'Costs (chemical, lot, machine)', 'invoice_amounts' => 'Invoice and bill amounts',
    'lot_profit' => 'Lot profit', 'pay' => 'Wages and pay', 'ledgers' => 'Party ledgers and balances'];
const TALLY = ['invoice' => 'Send invoices to Tally', 'invoice_edit' => 'Change invoices in Tally', 'purchase' => 'Send purchase bills to Tally', 'delete' => 'Delete vouchers in Tally'];

const ROLE_TEMPLATES = [
    'office' => ['label' => 'Office and accounts', 'short' => 'Office', 'desc' => 'Orders, purchases, sales bills and Tally. Sees rates and amounts.',
        'sections' => ['home' => ['view'], 'orders' => ['view', 'add', 'edit'], 'lots' => ['view'], 'skins' => ['view'], 'purchases' => ['view', 'add', 'edit'],
            'chemicals' => ['view'], 'dispatch' => ['view', 'add', 'edit'], 'reports' => ['view'], 'checks' => ['view']],
        'money' => ['rates', 'invoice_amounts', 'ledgers'], 'tally' => ['invoice', 'invoice_edit', 'purchase'], 'own_only' => false],
    'supervisor' => ['label' => 'Supervisor and production', 'short' => 'Supervisor', 'desc' => 'Lots, recipes, chemicals given and attendance. Sees no money.',
        'sections' => ['home' => ['view'], 'lots' => ['view', 'add', 'edit'], 'skins' => ['view'], 'chemicals' => ['view', 'add'],
            'recipes' => ['view', 'add', 'edit'], 'attendance' => ['view', 'add', 'edit'], 'checks' => ['view']],
        'money' => [], 'tally' => [], 'own_only' => true],
    'store' => ['label' => 'Store and purchase', 'short' => 'Store', 'desc' => 'Skins and chemicals in and out, and purchases. Sees rates only.',
        'sections' => ['home' => ['view'], 'skins' => ['view', 'add', 'edit'], 'purchases' => ['view', 'add', 'edit'], 'chemicals' => ['view', 'add', 'edit']],
        'money' => ['rates'], 'tally' => ['purchase'], 'own_only' => true],
    'viewer' => ['label' => 'Look only', 'short' => 'Look only', 'desc' => 'Can look at lots and orders. Cannot change anything. Sees no money.', 'sections' => ['home' => ['view'], 'lots' => ['view'], 'orders' => ['view']], 'money' => [], 'tally' => [], 'own_only' => true],
];

// keep only known keys, in a fixed shape; a plan can narrow the sections
function perms_clean($p, ?array $planSections = null): array {
    $p = is_array($p) ? $p : [];
    $o = ['sections' => [], 'money' => [], 'tally' => [], 'own_only' => !empty($p['own_only'])];
    foreach ((array)($p['sections'] ?? []) as $s => $acts) {
        if (!isset(SECTIONS[$s]) || ($planSections !== null && !in_array($s, $planSections, true))) continue;
        $a = array_values(array_intersect(ACTIONS, (array)$acts));
        if ($a && !in_array('view', $a, true)) array_unshift($a, 'view');   // adding or editing needs seeing
        if ($a) $o['sections'][$s] = $a;
    }
    $o['money'] = array_values(array_intersect(array_keys(MONEY), (array)($p['money'] ?? [])));
    $o['tally'] = array_values(array_intersect(array_keys(TALLY), (array)($p['tally'] ?? [])));
    return $o;
}
// (12-Dec-2026) true when every tick in $p is one $u has too: someone who may let people in can't hand out more than they have
function perms_within(array $u, array $p): bool {
    if (!empty($u['is_owner'])) return true;
    $mine = perms_of($u);
    foreach ($p['sections'] as $s => $acts) if (array_diff($acts, $mine['sections'][$s] ?? [])) return false;
    if (array_diff($p['money'], $mine['money']) || array_diff($p['tally'], $mine['tally'])) return false;
    return !($mine['own_only'] && !$p['own_only']);
}
function perms_of(array $u): array { return perms_clean(json_decode((string)($u['perms'] ?? ''), true)); }
function can(array $u, string $section, string $act = 'view'): bool {
    if (!empty($u['is_owner'])) return true;
    return in_array($act, perms_of($u)['sections'][$section] ?? [], true);
}
function sees_money(array $u, string $k): bool { return !empty($u['is_owner']) || in_array($k, perms_of($u)['money'], true); }
function can_tally(array $u, string $k): bool { return !empty($u['is_owner']) || in_array($k, perms_of($u)['tally'], true); }
// "only their own entries editable": others' entries may be looked at but not changed
function can_change_entry(array $u, string $section, string $act, ?int $enteredBy): bool {
    if (!can($u, $section, $act)) return false;
    if (!empty($u['is_owner'])) return true;
    return !perms_of($u)['own_only'] || $enteredBy === (int)$u['id'];
}
function need(array $u, string $section, string $act = 'view'): void { if (!can($u, $section, $act)) fail('You do not have access to this. Ask the owner.', 403); }
// what the phone gets told, so it can hide what the person may not use (the server checks again on every call)
function perms_for_app(array $u): array {
    if (!empty($u['is_owner'])) {
        $all = []; foreach (SECTIONS as $s => $_) $all[$s] = ACTIONS;
        return ['sections' => $all, 'money' => array_keys(MONEY), 'tally' => array_keys(TALLY), 'own_only' => false, 'owner' => true];
    }
    return perms_of($u) + ['owner' => false];
}
