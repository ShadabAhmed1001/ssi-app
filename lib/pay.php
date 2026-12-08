<?php
// Pay rules for SSI attendance (agreed with the owner, 7–8 Dec 2026). Pure functions: no database, so they can be tested on their own.
//
//  * Duty time: settings duty_start–duty_end (default 09:00–19:00), or the worker's own. Lunch is part of duty time;
//    settings lunch_minutes (default 0) is taken off both duty time and a day's hours when set.
//  * Hours worked = out-time minus in-time. Early coming makes up for early leaving.
//  * Short time and extra time are netted over the whole pay period (weekly: Sun–Sat; monthly: the month):
//    a short day eats extra time from other days first. What is left is paid as overtime, or cut, at the same hourly rate.
//    No grace minutes.
//  * Hourly rate: weekly = day wage / duty hours; monthly = (salary / days in that month) / duty hours.
//  * Weekly workers are paid for the working days they were present. Monthly staff get the salary for every day of the
//    month (weekly off and holidays included), less each working day absent or on leave.
//  * Work on the weekly off (Sunday) or a holiday: paid extra at the hourly rate for the hours worked
//    (a full duty day = one extra day's pay, half a day = half). Those hours are not netted against short days.
//  * Piece-rate workers: pieces x rate per job; no duty time.
//  * A working day with no mark, or a present day with a time missing, is listed as a problem to fix before paying.

declare(strict_types=1);

function pay_min(?string $t): ?int {
    if ($t === null || $t === '') return null;
    if (!preg_match('/^(\d{1,2}):(\d{2})/', $t, $m)) return null;
    return (int)$m[1] * 60 + (int)$m[2];
}

function pay_duty_minutes(array $w, array $s): int {
    $a = pay_min($w['duty_start'] ?? null) ?? pay_min($s['duty_start'] ?? '09:00');
    $b = pay_min($w['duty_end'] ?? null) ?? pay_min($s['duty_end'] ?? '19:00');
    $span = $b - $a; if ($span <= 0) $span += 1440;
    $lunch = max(0, (int)($s['lunch_minutes'] ?? 0));
    return max(60, $span - $lunch);
}

// minutes worked on one day; lunch is taken off only when the person was in for 5 hours or more
function pay_worked(array $mark, array $s): ?int {
    $a = pay_min($mark['in_time'] ?? null); $b = pay_min($mark['out_time'] ?? null);
    if ($a === null || $b === null) return null;
    $span = $b - $a; if ($span < 0) $span += 1440;
    $lunch = max(0, (int)($s['lunch_minutes'] ?? 0));
    return $span >= 300 ? $span - $lunch : $span;
}

function pay_is_off(string $d, array $s, array $holidays): bool {
    $w = (int)date('w', strtotime($d . ' 12:00:00'));
    return $w === (int)($s['weekly_off'] ?? 0) || isset($holidays[$d]);
}

function pay_days(string $from, string $to): array {
    $out = []; $t = strtotime($from . ' 12:00:00'); $e = strtotime($to . ' 12:00:00');
    for (; $t <= $e; $t += 86400) $out[] = date('Y-m-d', $t);
    return $out;
}

// the pay period a date falls in: weekly Sun–Sat (paid Saturday), monthly the calendar month
function pay_period(string $type, string $d): array {
    $t = strtotime($d . ' 12:00:00');
    if ($type === 'monthly') return [date('Y-m-01', $t), date('Y-m-t', $t)];
    $w = (int)date('w', $t);
    return [date('Y-m-d', $t - $w * 86400), date('Y-m-d', $t + (6 - $w) * 86400)];
}

function r2(float $x): float { return round($x, 2); }

/**
 * Work out one worker's pay for one period.
 * $marks: date => mark row; $pieces: list of [d, job, qty, rate]; $holidays: date => name.
 * $advances: list of [id, d, amount, instalment, repaid] (repaid = already taken back).
 */
function pay_sheet(array $w, string $from, string $to, array $marks, array $pieces, array $s, array $holidays, array $advances = [], ?string $today = null): array {
    $today = $today ?? date('Y-m-d');
    $type = $w['pay_type'];
    $res = ['worker_id' => (int)$w['id'], 'name' => $w['name'], 'pay_type' => $type, 'from' => $from, 'to' => $to,
            'days_present' => 0, 'days_absent' => 0, 'days_leave' => 0, 'off_days_worked_min' => 0,
            'duty_min' => 0, 'balance_min' => 0, 'base' => 0.0, 'overtime' => 0.0, 'short_cut' => 0.0, 'off_extra' => 0.0,
            'pieces' => [], 'piece_total' => 0.0, 'problems' => [], 'checks' => [], 'days' => []];
    $joined = $w['joined_on'] ?? null; $left = $w['left_on'] ?? null;

    if ($type === 'piece') {
        $byJob = [];
        foreach ($pieces as $p) {
            if ($p['d'] < $from || $p['d'] > $to) continue;
            $k = $p['job'] . '|' . $p['rate'];
            if (!isset($byJob[$k])) $byJob[$k] = ['job' => $p['job'], 'rate' => (float)$p['rate'], 'qty' => 0.0];
            $byJob[$k]['qty'] += (float)$p['qty'];
            if ((float)$p['rate'] <= 0) $res['problems'][] = $p['d'] . ': no rate set for ' . $p['job'];
        }
        foreach ($byJob as $j) { $j['amount'] = r2($j['qty'] * $j['rate']); $res['pieces'][] = $j; $res['piece_total'] += $j['amount']; }
        foreach (pay_days($from, $to) as $d) { $m = $marks[$d] ?? null; if ($m && $m['status'] === 'P') $res['days_present']++; elseif ($m && $m['status'] === 'A') $res['days_absent']++; elseif ($m && $m['status'] === 'L') $res['days_leave']++; }
        $res['piece_total'] = r2($res['piece_total']);
        $res['gross'] = $res['piece_total'];
    } else {
        $duty = pay_duty_minutes($w, $s); $res['duty_min'] = $duty;
        $balance = 0; $base = 0.0; $offExtra = 0.0; $hourlyForBalance = null;
        foreach (pay_days($from, $to) as $d) {
            if ($joined && $d < $joined) continue;
            if ($left && $d > $left) continue;
            $dayRate = $type === 'monthly' ? (float)$w['monthly_salary'] / (int)date('t', strtotime($d . ' 12:00:00')) : (float)$w['day_wage'];
            $perMin = $dayRate / $duty;
            if ($hourlyForBalance === null) $hourlyForBalance = $perMin;
            $off = pay_is_off($d, $s, $holidays);
            $m = $marks[$d] ?? null;
            $day = ['d' => $d, 'off' => $off, 'status' => $m['status'] ?? '', 'worked' => null, 'diff' => 0];
            if ($off) {
                if ($type === 'monthly') $base += $dayRate;          // salaried: weekly off and holidays are paid
                if ($m && $m['status'] === 'P') {
                    $wk = pay_worked($m, $s);
                    if ($wk === null) $res['problems'][] = $d . ': worked on a day off but the in or out time is missing';
                    else { $offExtra += $wk * $perMin; $res['off_days_worked_min'] += $wk; $day['worked'] = $wk; }
                }
            } else {
                if (!$m) { if ($d <= $today) $res['problems'][] = $d . ': not marked'; else $res['days_to_come'] = ($res['days_to_come'] ?? 0) + 1; $day['status'] = $d <= $today ? '?' : ''; }
                elseif ($m['status'] === 'P') {
                    $res['days_present']++; $base += $dayRate;
                    $wk = pay_worked($m, $s);
                    if ($wk === null) $res['problems'][] = $d . ': ' . (($m['in_time'] ?? '') === '' ? 'in' : 'out') . ' time missing';
                    else { $balance += $wk - $duty; $day['worked'] = $wk; $day['diff'] = $wk - $duty;
                        if ($wk - $duty > 180) $res['checks'][] = $d . ': ' . intdiv($wk - $duty, 60) . 'h ' . str_pad((string)(($wk - $duty) % 60), 2, '0', STR_PAD_LEFT) . 'm extra in one day (' . substr((string)$m['in_time'], 0, 5) . '–' . substr((string)$m['out_time'], 0, 5) . ')'; }
                } elseif ($m['status'] === 'A') $res['days_absent']++;
                else $res['days_leave']++;
            }
            $res['days'][] = $day;
        }
        // the balance is paid or cut at the period's hourly rate (for monthly staff the rate of the month; weekly the day wage)
        $perMin = $hourlyForBalance ?? 0.0;
        $res['balance_min'] = $balance;
        $res['base'] = r2($base);
        $res['overtime'] = $balance > 0 ? r2($balance * $perMin) : 0.0;
        $res['short_cut'] = $balance < 0 ? r2($balance * $perMin) : 0.0;
        $res['off_extra'] = r2($offExtra);
        $res['hourly'] = r2($perMin * 60);
        $res['gross'] = r2($res['base'] + $res['overtime'] + $res['short_cut'] + $res['off_extra']);
    }
    // advances: oldest first; each takes its instalment (or all that is left when no instalment is set); never more than the pay
    $cut = 0.0; $left = max(0.0, $res['gross']); $owed = 0.0;
    usort($advances, fn($a, $b) => strcmp($a['d'] . sprintf('%09d', $a['id']), $b['d'] . sprintf('%09d', $b['id'])));
    foreach ($advances as $a) {
        $rem = r2((float)$a['amount'] - (float)$a['repaid']); if ($rem <= 0) continue;
        $owed += $rem;
        $take = (float)$a['instalment'] > 0 ? min($rem, (float)$a['instalment']) : $rem;
        $take = min($take, $left); $cut += $take; $left -= $take;
    }
    $res['advance_owed'] = r2($owed);
    $res['advance_cut'] = r2($cut);
    $res['net'] = round($res['gross'] - $cut);                 // paid in whole rupees
    return $res;
}
