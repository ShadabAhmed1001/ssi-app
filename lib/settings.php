<?php
// Every factory setting, with its type and default (piece 1, 10-Dec-2026). Nothing factory-specific is written into the code:
// it comes from here, set at setup and changeable in the app. More keys are added as each section moves to the server.
declare(strict_types=1);

const SETTINGS = [
    // company
    'company_name' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'Company name'],
    'company_short' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'Short name (shown in the app bar)'],
    'company_logo' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'Logo (picture address)', 'max' => 500],
    'gstin' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'GSTIN', 're' => '/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/'],
    'address' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'Address', 'max' => 400],
    'state' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'State'],
    'pincode' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'PIN code', 're' => '/^$|^\d{6}$/'],
    'phone' => ['t' => 'text', 'd' => '', 'g' => 'Company', 'l' => 'Phone'],
    // year, units, formats
    'fy_start_month' => ['t' => 'int', 'd' => 4, 'min' => 1, 'max' => 12, 'g' => 'Year and units', 'l' => 'Financial year starts in month'],
    'area_unit' => ['t' => 'choice', 'd' => 'sqft', 'c' => ['sqft', 'sqm', 'sqdm'], 'g' => 'Year and units', 'l' => 'Area unit'],
    'weight_unit' => ['t' => 'choice', 'd' => 'kg', 'c' => ['kg', 'lb'], 'g' => 'Year and units', 'l' => 'Weight unit'],
    'currency' => ['t' => 'text', 'd' => 'INR', 'g' => 'Year and units', 'l' => 'Currency code'],
    'currency_symbol' => ['t' => 'text', 'd' => '₹', 'g' => 'Year and units', 'l' => 'Currency symbol'],
    'date_format' => ['t' => 'choice', 'd' => 'DD-MMM-YY', 'c' => ['DD-MMM-YY', 'DD-MM-YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY'], 'g' => 'Year and units', 'l' => 'Date format'],
    'time_zone' => ['t' => 'text', 'd' => 'Asia/Kolkata', 'g' => 'Year and units', 'l' => 'Time zone'],
    'language' => ['t' => 'choice', 'd' => 'en', 'c' => ['en', 'hi', 'ur', 'ta', 'bn'], 'g' => 'Year and units', 'l' => 'Language'],
    // numbering
    'lot_prefix' => ['t' => 'text', 'd' => 'L', 'g' => 'Numbering', 'l' => 'Lot number starts with'],
    'po_prefix' => ['t' => 'text', 'd' => 'PO', 'g' => 'Numbering', 'l' => 'PO number starts with'],
    'purchase_prefix' => ['t' => 'text', 'd' => 'P', 'g' => 'Numbering', 'l' => 'Skin purchase number starts with'],
    'invoice_prefix' => ['t' => 'text', 'd' => 'APP-', 'g' => 'Numbering', 'l' => 'App invoice number starts with'],
    'number_digits' => ['t' => 'int', 'd' => 3, 'min' => 1, 'max' => 8, 'g' => 'Numbering', 'l' => 'Digits in numbers'],
    // Tally
    'tally_on' => ['t' => 'bool', 'd' => false, 'g' => 'Tally', 'l' => 'Use Tally'],
    'tally_company' => ['t' => 'text', 'd' => '', 'g' => 'Tally', 'l' => 'Company name in Tally'],
    'tally_port' => ['t' => 'int', 'd' => 9000, 'min' => 1, 'max' => 65535, 'g' => 'Tally', 'l' => 'Tally port'],
    'tally_sales_type' => ['t' => 'text', 'd' => 'SALE', 'g' => 'Tally', 'l' => 'Sales voucher type'],
    'tally_purchase_type' => ['t' => 'text', 'd' => 'Purchase', 'g' => 'Tally', 'l' => 'Purchase voucher type'],
    'tally_sales_ledger' => ['t' => 'text', 'd' => 'Sales', 'g' => 'Tally', 'l' => 'Sales ledger'],
    'tally_purchase_ledger' => ['t' => 'text', 'd' => 'Purchase', 'g' => 'Tally', 'l' => 'Purchase ledger'],
    'tally_cgst_in' => ['t' => 'text', 'd' => 'Input CGST', 'g' => 'Tally', 'l' => 'Input CGST ledger'],
    'tally_sgst_in' => ['t' => 'text', 'd' => 'Input SGST', 'g' => 'Tally', 'l' => 'Input SGST ledger'],
    'tally_igst_in' => ['t' => 'text', 'd' => 'Input IGST', 'g' => 'Tally', 'l' => 'Input IGST ledger'],
    'tally_cgst_out' => ['t' => 'text', 'd' => 'Output CGST', 'g' => 'Tally', 'l' => 'Output CGST ledger'],
    'tally_sgst_out' => ['t' => 'text', 'd' => 'Output SGST', 'g' => 'Tally', 'l' => 'Output SGST ledger'],
    'tally_igst_out' => ['t' => 'text', 'd' => 'Output IGST', 'g' => 'Tally', 'l' => 'Output IGST ledger'],
    'tally_round_ledger' => ['t' => 'text', 'd' => 'Rounding Off', 'g' => 'Tally', 'l' => 'Round-off ledger'],
    'tally_godown' => ['t' => 'text', 'd' => 'Main Location', 'g' => 'Tally', 'l' => 'Godown'],
    'tally_batch' => ['t' => 'text', 'd' => 'Primary Batch', 'g' => 'Tally', 'l' => 'Batch'],
    // production
    'stages' => ['t' => 'list', 'd' => [], 'g' => 'Production', 'l' => 'Stages, in order'],
    'sections_off' => ['t' => 'list', 'd' => [], 'g' => 'Production', 'l' => 'Sections switched off'],
    // people (12-Dec-2026): the production app hides what each person's ticks don't allow. Off until the owner switches it on;
    // the server checks every record it is sent either way.
    'app_follows_ticks' => ['t' => 'bool', 'd' => false, 'g' => 'People', 'l' => 'The production app follows each person\'s choices (hides menus, buttons and money they are not given)'],
    // records (12-Dec-2026): where the production app keeps its records. Off: OneDrive, as before (the owner's phone copies them here).
    // On: here on the server; phones work without internet and send their changes when it comes back. Only the owner switches it.
    'records_on_server' => ['t' => 'bool', 'd' => false, 'g' => 'Records', 'l' => 'Keep the production app\'s records on this server instead of OneDrive'],
    // attendance (as the attendance server has them)
    'duty_start' => ['t' => 'time', 'd' => '09:00', 'g' => 'Attendance', 'l' => 'Duty starts'],
    'duty_end' => ['t' => 'time', 'd' => '19:00', 'g' => 'Attendance', 'l' => 'Duty ends'],
    'lunch_in_duty' => ['t' => 'bool', 'd' => true, 'g' => 'Attendance', 'l' => 'Lunch is part of duty time'],
    'weekly_off' => ['t' => 'choice', 'd' => 'Sun', 'c' => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'none'], 'g' => 'Attendance', 'l' => 'Weekly off'],
    'week_starts' => ['t' => 'choice', 'd' => 'Sun', 'c' => ['Sun', 'Mon', 'Sat'], 'g' => 'Attendance', 'l' => 'Pay week starts'],
    'grace_minutes' => ['t' => 'int', 'd' => 0, 'min' => 0, 'max' => 120, 'g' => 'Attendance', 'l' => 'Grace minutes'],
    'leave_paid' => ['t' => 'bool', 'd' => false, 'g' => 'Attendance', 'l' => 'Leave is paid'],
];
// settings only the owner changes, even for someone with the Settings tick (who follows which ticks; where the records live)
const OWNER_ONLY_SETTINGS = ['app_follows_ticks', 'records_on_server'];
// the platform's own settings (factory 0): the product's name and look, so a rename needs no code change
const PLATFORM_SETTINGS = [
    'brand_name' => ['t' => 'text', 'd' => 'Hidelogic', 'g' => 'Brand', 'l' => 'Product name'],
    'brand_tagline' => ['t' => 'text', 'd' => 'Every hide, every stage, under control.', 'g' => 'Brand', 'l' => 'Tagline'],
    'brand_color' => ['t' => 'text', 'd' => '#0F4C5C', 'g' => 'Brand', 'l' => 'Main colour', 're' => '/^#[0-9A-Fa-f]{6}$/'],
    'brand_accent' => ['t' => 'text', 'd' => '#C8843B', 'g' => 'Brand', 'l' => 'Accent colour', 're' => '/^#[0-9A-Fa-f]{6}$/'],
    'brand_logo' => ['t' => 'text', 'd' => 'stages', 'g' => 'Brand', 'l' => 'Logo', 'max' => 500],
];

// check one value against its catalogue entry; returns the cleaned value or calls fail()
function setting_clean(array $def, $v, string $k) {
    switch ($def['t']) {
        case 'bool': if (!is_bool($v)) fail("$k: yes or no needed"); return $v;
        case 'int': if (!is_int($v) && !(is_string($v) && preg_match('/^-?\d+$/', $v))) fail("$k: whole number needed"); $v = (int)$v;
            if ((isset($def['min']) && $v < $def['min']) || (isset($def['max']) && $v > $def['max'])) fail("$k is out of range"); return $v;
        case 'time': if (!is_string($v) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v)) fail("$k: time like 09:30 needed"); return $v;
        case 'choice': if (!in_array($v, $def['c'], true)) fail("$k: one of " . implode(', ', $def['c'])); return $v;
        case 'list': if (!is_array($v) || count($v) > 200) fail("$k: a list needed"); $o = [];
            foreach ($v as $x) { if (!is_string($x) || mb_strlen(trim($x)) < 1 || mb_strlen($x) > 80) fail("$k: each item 1 to 80 letters"); $o[] = trim($x); } return $o;
        default: if (!is_string($v)) fail("$k: text needed"); $v = trim($v);
            if (mb_strlen($v) > ($def['max'] ?? 120)) fail("$k is too long");
            if (isset($def['re']) && !preg_match($def['re'], $v)) fail("$k is not in the right form"); return $v;
    }
}
function settings_of(int $fid): array {
    $cat = $fid === 0 ? PLATFORM_SETTINGS : SETTINGS; $o = [];
    foreach ($cat as $k => $d) $o[$k] = $d['d'];
    foreach (rows('SELECT k, v FROM settings WHERE factory_id=?', [$fid]) as $r) if (isset($cat[$r['k']])) $o[$r['k']] = json_decode($r['v'], true);
    return $o;
}
function settings_save(int $fid, array $vals, ?int $by): array {
    $cat = $fid === 0 ? PLATFORM_SETTINGS : SETTINGS; $clean = [];
    foreach ($vals as $k => $v) { if (!isset($cat[$k])) fail("Unknown setting: $k"); $clean[$k] = setting_clean($cat[$k], $v, $k); }
    foreach ($clean as $k => $v) q('INSERT INTO settings (factory_id, k, v, updated_at, updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE v=VALUES(v), updated_at=VALUES(updated_at), updated_by=VALUES(updated_by)',
        [$fid, $k, json_encode($v, JSON_UNESCAPED_UNICODE), now(), $by]);
    return $clean;
}
