<?php
declare(strict_types=1);
require __DIR__ . '/../lib/pay.php';
$fail = 0;
function eq($name, $got, $want) { global $fail; if (abs((float)$got - (float)$want) > 0.005) { $fail++; echo "FAIL $name: got $got want $want\n"; } else echo "ok   $name\n"; }
$S = ['duty_start' => '09:00', 'duty_end' => '19:00', 'lunch_minutes' => '0', 'weekly_off' => '0'];
$H = [];
// week Sun 6 Dec – Sat 12 Dec 2026
[$f, $t] = pay_period('weekly', '2026-12-09'); eq('week starts Sunday', strtotime($f), strtotime('2026-12-06')); eq('week ends Saturday', strtotime($t), strtotime('2026-12-12'));
$W = ['id' => 1, 'name' => 'Ravi', 'pay_type' => 'weekly', 'day_wage' => 600, 'monthly_salary' => 0];
$P = fn($in, $out) => ['status' => 'P', 'in_time' => $in, 'out_time' => $out];
// six full days 9-7: 6 x 600 = 3600
$m = []; foreach (['07','08','09','10','11','12'] as $d) $m["2026-12-$d"] = $P('09:00', '19:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('full week', $r['gross'], 3600); eq('no problems', count($r['problems']), 0);
// Monday 1h short, Tuesday 1h extra -> nets to zero
$m['2026-12-07'] = $P('09:00', '18:00'); $m['2026-12-08'] = $P('09:00', '20:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('short eaten by extra', $r['gross'], 3600); eq('balance 0', $r['balance_min'], 0);
// early coming makes up for early leaving: 8:00-18:00 = 10h
$m['2026-12-07'] = $P('08:00', '18:00'); $m['2026-12-08'] = $P('09:00', '19:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('early in covers early out', $r['gross'], 3600);
// 2h overtime on Wednesday: hourly = 600/10 = 60 -> +120
$m['2026-12-09'] = $P('09:00', '21:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('2h overtime', $r['gross'], 3720); eq('overtime 120', $r['overtime'], 120);
// Thursday 30 min short: balance +90 min -> +90
$m['2026-12-10'] = $P('09:30', '19:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('net 90 min overtime', $r['overtime'], 90);
// absent Friday: 5 days base 3000 + 90 OT
$m['2026-12-11'] = ['status' => 'A'];
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('absent day unpaid', $r['gross'], 3090);
// half Sunday: 5h -> half a day = 300
$m['2026-12-06'] = $P('09:00', '14:00');
$r = pay_sheet($W, $f, $t, $m, [], $S, $H); eq('half Sunday = half day', $r['off_extra'], 300); eq('gross', $r['gross'], 3390);
// short week overall: only short days -> cut
$m2 = []; foreach (['07','08','09','10','11','12'] as $d) $m2["2026-12-$d"] = $P('09:00', '18:30');
$r = pay_sheet($W, $f, $t, $m2, [], $S, $H); eq('3h short cut', $r['short_cut'], -180); eq('gross after cut', $r['gross'], 3420);
// missing time and missing mark are problems
$m3 = $m2; unset($m3['2026-12-12']); $m3['2026-12-11'] = ['status' => 'P', 'in_time' => '09:00', 'out_time' => null];
$r = pay_sheet($W, $f, $t, $m3, [], $S, $H, [], '2026-12-31'); eq('two problems', count($r['problems']), 2);
// festival holiday on Thursday: weekly worker not paid for it unless worked
$H2 = ['2026-12-10' => 'Festival']; $m4 = $m; unset($m4['2026-12-06']); $m4['2026-12-11'] = $P('09:00', '19:00'); $m4['2026-12-10'] = $P('09:00', '13:00');
$r = pay_sheet($W, $f, $t, $m4, [], $S, $H2); eq('holiday worked 4h = 240 extra', $r['off_extra'], 240);
// monthly: Dec 2026 = 31 days, salary 31000 -> 1000/day, 100/h
$M = ['id' => 2, 'name' => 'Asif', 'pay_type' => 'monthly', 'monthly_salary' => 31000, 'day_wage' => 0];
[$mf, $mt] = pay_period('monthly', '2026-12-15');
$mm = []; foreach (pay_days($mf, $mt) as $d) if (!pay_is_off($d, $S, [])) $mm[$d] = $P('09:00', '19:00');
$r = pay_sheet($M, $mf, $mt, $mm, [], $S, []); eq('full month', $r['gross'], 31000);
$mm['2026-12-14'] = ['status' => 'A']; $mm['2026-12-15'] = $P('09:00', '17:00');
$r = pay_sheet($M, $mf, $mt, $mm, [], $S, []); eq('1 absent, 2h short', $r['gross'], 31000 - 1000 - 200);
// joined mid-month: from 16 Dec -> 16 days paid incl. Sundays
$M2 = $M + []; $M2['joined_on'] = '2026-12-16';
$r = pay_sheet($M2, $mf, $mt, $mm, [], $S, []); eq('joined 16th', $r['base'], 16000);
// lunch setting 60 min: duty 9h; a 9-19 day = 10h span -> 9h worked = balance 0
$SL = $S; $SL['lunch_minutes'] = '60';
$r = pay_sheet($W, $f, $t, $m2, [], $SL, []); eq('lunch: 9-18:30 is 30 min short x6', $r['balance_min'], -180);
// piece rate
$PW = ['id' => 3, 'name' => 'Salim', 'pay_type' => 'piece'];
$pc = [['d' => '2026-12-07', 'job' => 'Setting', 'qty' => 400, 'rate' => 1.5], ['d' => '2026-12-08', 'job' => 'Setting', 'qty' => 350, 'rate' => 1.5], ['d' => '2026-12-08', 'job' => 'Trimming', 'qty' => 200, 'rate' => 1], ['d' => '2026-12-20', 'job' => 'Setting', 'qty' => 99, 'rate' => 1.5]];
$r = pay_sheet($PW, $f, $t, [], $pc, $S, []); eq('pieces', $r['gross'], 750 * 1.5 + 200);
// advances: 2000 in instalments of 500 + 300 all at once; already 500 repaid of the first
$adv = [['id' => 1, 'd' => '2026-11-01', 'amount' => 2000, 'instalment' => 500, 'repaid' => 500], ['id' => 2, 'd' => '2026-12-01', 'amount' => 300, 'instalment' => 0, 'repaid' => 0]];
$r = pay_sheet($W, $f, $t, $m, [], $S, $H, $adv); eq('advance cut', $r['advance_cut'], 800); eq('advance owed', $r['advance_owed'], 1800); eq('net', $r['net'], 3390 - 800);
$r = pay_sheet($PW, $f, $t, [], [['d' => '2026-12-07', 'job' => 'Setting', 'qty' => 100, 'rate' => 1.5]], $S, [], $adv); eq('cut never more than pay', $r['advance_cut'], 150); eq('net 0', $r['net'], 0);
echo $fail ? "\n$fail FAILED\n" : "\nall pay tests passed\n"; exit($fail ? 1 : 0);
