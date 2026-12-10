# =============================================================================================
#  SSI Tally helper (6-Dec-2026)
#  Replaces Excel for the work it still does with Tally. Runs on the office PC every few minutes
#  (Windows Task Scheduler), talks to Tally on http://localhost:9000 and to the app through the
#  files in OneDrive\SSI\PRODUCTION\Phone entries\app.
#
#  Step 1 (this file, mode "shadow"): it only READS Tally, the same way Excel does, and writes its
#  files into app\helper-out so they can be compared with Excel's. It never posts to Tally and
#  never touches the files Excel and the app use.
#
#  Every request names our company (SVCURRENTCOMPANY), so another company that is open in the same
#  Tally is never read or written. While our company is not open, the helper waits.
#  Log: app\helper-out\helper-log.txt   Status: app\helper-out\helper-status.json
# =============================================================================================
param(
    [string]$Mode = "shadow",          # shadow: read only, files into app\helper-out
    [switch]$Force,                    # read everything now, whatever the time since the last read
    [string]$AppDir = "C:\OneDrive\SSI\PRODUCTION\Phone entries\app",
    [string]$TallyUrl = "http://localhost:9000",
    [string]$Company = "S. S. International",
    [int]$EveryMinutes = 30,
    [string]$InvDir = "C:\OneDrive\SSI\Accountancy\tally data\SSI\XML DATA",   # invoice files the app makes (Excel: TallyLink INV_DIR)
    [string]$AttUrl = "https://app.s-s-international.com/api/?a=backup",            # attendance server backup (8-Dec-2026)
    [string]$AttKeyFile = "C:\Users\admin\Documents\SSI\att-backup-key.txt",      # its key: this PC only (local Documents), never in OneDrive
    [string]$AttBackupDir = "C:\OneDrive\SSI\PRODUCTION\Phone entries\attendance-backups"
)
$ErrorActionPreference = "Stop"
# the switch to posting (10-Dec-2026): helper\mode.txt holding "live" (or "shadow") beats -Mode, so the scheduled task never needs changing
try { $mf = Join-Path $PSScriptRoot "mode.txt"; if (Test-Path -LiteralPath $mf) { $m0 = ([System.IO.File]::ReadAllText($mf)).Trim().ToLower(); if ($m0 -eq "live" -or $m0 -eq "shadow") { $Mode = $m0 } } } catch { }
$Live = ($Mode -eq "live")
if ($PSVersionTable.PSVersion.Major -lt 6) { Remove-TypeData System.Array -ErrorAction SilentlyContinue }   # Windows PowerShell 5.1: arrays come out as {"value":..,"Count":..} otherwise
$Version = "8 (10-Dec-2026): posts in live mode (invoices, invoice updates, purchase bills, deletes, sync-now); practice in shadow mode; attendance backup"
$OutDir = Join-Path $AppDir "helper-out"
$DataDir = $(if ($Live) { $AppDir } else { $OutDir })   # live: the files the app reads; shadow: copies to compare with Excel's
$RawDir = Join-Path $OutDir "raw"
foreach ($d in @($OutDir, $RawDir)) { if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d | Out-Null } }
$LogFile = Join-Path $OutDir "helper-log.txt"
$StatusFile = Join-Path $OutDir "helper-status.json"
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Now-Text { (Get-Date).ToString("yyyy-MM-dd HH:mm:ss") }
function Log([string]$msg) {
    $line = (Now-Text) + "  " + $msg
    try { [System.IO.File]::AppendAllText($LogFile, $line + "`r`n", $Utf8) } catch { }
    Write-Output $line
}
# any error nothing else caught: written to the log with its line, and the run goes on so the status file is still written (9-Dec-2026)
trap { try { [System.IO.File]::AppendAllText($LogFile, (Now-Text) + "  error at line " + $_.InvocationInfo.ScriptLineNumber + ": " + $_.Exception.Message + "`r`n", $Utf8) } catch { }; continue }
function Write-Text([string]$path, [string]$text) {
    $tmp = $path + ".tmp"
    [System.IO.File]::WriteAllText($tmp, $text, $Utf8)
    Move-Item -LiteralPath $tmp -Destination $path -Force
}
function Read-JsonFile([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    $t = [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
    if ($t.Length -gt 0 -and [int]$t[0] -eq 0xFEFF) { $t = $t.Substring(1) }
    return ($t | ConvertFrom-Json)
}

# ---------------------------------------------------------------- talking to Tally
function X-Esc([string]$s) { return $s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace('"', "&quot;") }
function Company-Static { return "<SVCURRENTCOMPANY>" + (X-Esc $Company) + "</SVCURRENTCOMPANY>" }

# sends xml, returns Tally's reply as text, or $null when Tally does not answer
function Post-Tally([string]$xml, [int]$seconds = 120, [string]$raw = "") {
    try {
        $req = [System.Net.HttpWebRequest]::Create($TallyUrl)
        $req.Method = "POST"; $req.ContentType = "text/xml;charset=utf-8"
        $req.Timeout = $seconds * 1000; $req.ReadWriteTimeout = $seconds * 1000
        $body = $Utf8.GetBytes($xml)
        $req.ContentLength = $body.Length
        $s = $req.GetRequestStream(); $s.Write($body, 0, $body.Length); $s.Close()
        $resp = $req.GetResponse()
        $ms = New-Object System.IO.MemoryStream
        $resp.GetResponseStream().CopyTo($ms); $resp.Close()
        $b = $ms.ToArray()
        if ($b.Length -ge 2 -and $b[0] -eq 0xFF -and $b[1] -eq 0xFE) { $text = [System.Text.Encoding]::Unicode.GetString($b, 2, $b.Length - 2) }
        elseif ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) { $text = $Utf8.GetString($b, 3, $b.Length - 3) }
        elseif ($b.Length -ge 2 -and $b[1] -eq 0 -and $b[0] -ne 0) { $text = [System.Text.Encoding]::Unicode.GetString($b) }
        else { $text = $Utf8.GetString($b) }
        if ($raw -ne "" -and $Mode -eq "shadow") { try { [System.IO.File]::WriteAllText((Join-Path $RawDir ($raw + ".xml")), $text, $Utf8) } catch { } }
        return $text
    } catch { return $null }
}

# Tally's reply as an XML document; control characters Tally sometimes sends are dropped (as Excel does)
function To-Doc([string]$text) {
    $t = $text.Replace("&#4;", "").Replace("&#13;", " ").Replace("&#10;", " ")
    $t = [regex]::Replace($t, '&#(x[0-9A-Fa-f]+|[0-9]+);', {
        param($m)
        $v = $m.Groups[1].Value
        if ($v.StartsWith("x")) { $n = [Convert]::ToInt32($v.Substring(1), 16) } else { $n = [int]$v }
        if ($n -lt 32 -and $n -ne 9) { return " " } else { return $m.Value }
    })
    $t = [regex]::Replace($t, '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')
    $doc = New-Object System.Xml.XmlDocument
    $doc.LoadXml($t)
    return $doc
}

# a TDL collection request, like Excel's tpColl
function Coll([string]$id, [string]$type, [string]$fetch, [string]$filter = "", [string]$statics = "", [switch]$NoCompany, [string]$compute = "") {
    $st = "<SVEXPORTFORMAT>`$`$SysName:XML</SVEXPORTFORMAT>"
    if (-not $NoCompany -and $statics -notmatch "SVCURRENTCOMPANY") { $st += (Company-Static) }
    $st += $statics
    $x = "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>$id</ID></HEADER>" +
         "<BODY><DESC><STATICVARIABLES>$st</STATICVARIABLES><TDL><TDLMESSAGE>" +
         "<COLLECTION NAME=`"$id`" ISMODIFY=`"No`"><TYPE>$type</TYPE><FETCH>$fetch</FETCH>"
    foreach ($c in ($compute.Split(";") | Where-Object { $_ -ne "" })) { $x += "<COMPUTE>$c</COMPUTE>" }
    if ($filter -ne "") { $x += "<FILTER>${id}F</FILTER>" }
    $x += "</COLLECTION>"
    if ($filter -ne "") { $x += "<SYSTEM TYPE=`"Formulae`" NAME=`"${id}F`">$filter</SYSTEM>" }
    $x += "</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>"
    return $x
}

function Tx($node, [string]$path) {
    if ($null -eq $node) { return "" }
    $x = $node.SelectSingleNode($path)
    if ($null -eq $x) { return "" }
    return $x.InnerText.Trim()
}
function NameOf($node) { return ([string]$node.GetAttribute("NAME")).Trim() }
# a number from Tally's text: "1,234.50" "-12.00 kgs." "883.00/kgs." (like Excel's tpV)
function Num([string]$s) {
    $s = $s.Trim()
    if ($s -eq "") { return [double]0 }
    $m = [regex]::Match($s.Replace(",", ""), '^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?')
    if ($m.Success) { return [double]::Parse($m.Value, [System.Globalization.CultureInfo]::InvariantCulture) }
    return [double]0
}
function FirstWord([string]$s) { $p = $s.Trim().Split(" "); return $p[0] }
function LastWord([string]$s) { $p = $s.Trim().Split(" "); if ($p.Length -gt 1) { return $p[$p.Length - 1] } else { return "" } }
function Before-Slash([string]$s) { return $s.Split("/")[0] }

function FY-From { $d = Get-Date; $y = $d.Year; if ($d.Month -lt 4) { $y-- }; return "{0}0401" -f $y }
function FY-To { return (Get-Date).AddYears(1).ToString("yyyyMMdd") }
function FY-Short { $d = Get-Date; $y = $d.Year; if ($d.Month -lt 4) { $y-- }; return ("{0:00}-{1:00}" -f ($y % 100), (($y + 1) % 100)) }

# companies open in Tally; $null when Tally does not answer
function Loaded-Companies {
    $r = Post-Tally (Coll "PLC" "Company" "Name" -NoCompany) 10
    if ($null -eq $r) { return $null }
    $names = @()
    foreach ($n in (To-Doc $r).SelectNodes("//COMPANY")) { $nm = NameOf $n; if ($nm -ne "") { $names += $nm } }
    return ,$names
}

# ---------------------------------------------------------------- the reads (each like Excel's)
# TallyLink.TallyRefresh: customers (Sundry Debtors and below), stock items, this year's sale vouchers
function Read-Masters {
    $grp = @{}
    $r = Post-Tally (Coll "TLG" "Group" "Name,Parent") 120 "groups"
    if ($null -eq $r) { throw "Tally did not answer (groups)" }
    foreach ($n in (To-Doc $r).SelectNodes("//GROUP")) { $nm = NameOf $n; if ($nm -ne "") { $grp[$nm.ToUpper()] = (Tx $n "PARENT").ToUpper() } }
    $parties = New-Object System.Collections.ArrayList
    $r = Post-Tally (Coll "TLL" "Ledger" "Name,Parent,PartyGSTIN,LedStateName,LedGSTRegDetails,LedMailingDetails") 120 "ledgers-masters"
    if ($null -eq $r) { throw "Tally did not answer (ledgers)" }
    foreach ($n in (To-Doc $r).SelectNodes("//LEDGER")) {
        $nm = NameOf $n; $par = (Tx $n "PARENT").ToUpper(); $k = 0
        while ($par -ne "" -and $k -lt 12) { if ($par -eq "SUNDRY DEBTORS") { break }; if ($grp.ContainsKey($par)) { $par = $grp[$par] } else { $par = "" }; $k++ }
        if ($nm -ne "" -and $par -eq "SUNDRY DEBTORS") {
            $gstin = Tx $n "PARTYGSTIN"
            foreach ($x in $n.SelectNodes("LEDGSTREGDETAILS.LIST")) { if ((Tx $x "GSTIN") -ne "") { $gstin = Tx $x "GSTIN" } }
            $st = Tx $n "LEDSTATENAME"; $addr = ""; $pin = ""
            foreach ($x in $n.SelectNodes("LEDMAILINGDETAILS.LIST")) {
                if ((Tx $x "STATE") -ne "") { $st = Tx $x "STATE" }
                $addr = ""
                foreach ($a in $x.SelectNodes(".//ADDRESS")) { if ($a.InnerText.Trim() -ne "") { if ($addr -ne "") { $addr += ", " }; $addr += $a.InnerText.Trim() } }
                $pin = Tx $x "PINCODE"
            }
            [void]$parties.Add(@($nm, $gstin.ToUpper(), $st, $addr, $pin))
        }
    }
    $items = New-Object System.Collections.ArrayList
    $r = Post-Tally (Coll "TLI" "StockItem" "Name,Parent,BaseUnits,HSNDetails,ClosingBalance,ClosingRate,ClosingValue,OpeningBalance,OpeningRate,OpeningValue" -compute "SSILPRICE:`$_LastPurcPrice;SSILCOST:`$_LastPurcCost") 120 "stockitems"
    if ($null -eq $r) { throw "Tally did not answer (stock items)" }
    $stock = @{}
    foreach ($n in (To-Doc $r).SelectNodes("//STOCKITEM")) {
        $nm = NameOf $n; $c = ""
        foreach ($x in $n.SelectNodes(".//HSNCODE")) { if ($x.InnerText.Trim() -ne "") { $c = $x.InnerText.Trim() } }
        if ($nm -ne "") {
            [void]$items.Add(@($nm, (Tx $n "PARENT"), (Tx $n "BASEUNITS"), $c))
            $stock[$nm.ToUpper()] = @{ qty = (Num (FirstWord (Tx $n "CLOSINGBALANCE"))); rate = $(if ((Tx $n "SSILPRICE") -ne "") { Num (Before-Slash (Tx $n "SSILPRICE")) } else { $null }); cost = (Num (Before-Slash (Tx $n "SSILCOST"))); closingRate = (Num (Before-Slash (Tx $n "CLOSINGRATE"))) }   # rate: Tallys last purchase price this year; none = the app keeps the rate it has (as with Excel)
        }
    }
    $fy = FY-Short; $y = 2000 + [int]$fy.Substring(0, 2)
    $sales = New-Object System.Collections.ArrayList; $lastN = 0
    $r = Post-Tally (Coll "TLV" "Voucher" "VoucherNumber,Date,VoucherTypeName,PartyLedgerName,Reference" "`$VoucherTypeName = `"SALE`" OR `$`$IsSales:`$VoucherTypeName" ("<SVFROMDATE>{0}0401</SVFROMDATE><SVTODATE>{1}0331</SVTODATE>" -f $y, ($y + 1))) 120 "sales-list"
    if ($null -eq $r) { throw "Tally did not answer (sales list)" }
    foreach ($n in (To-Doc $r).SelectNodes("//VOUCHER")) {
        $c = Tx $n "VOUCHERNUMBER"
        if ($c -ne "") {
            [void]$sales.Add(@($c, (Tx $n "DATE"), (Tx $n "PARTYLEDGERNAME"), (Tx $n "REFERENCE"), (Tx $n "VOUCHERTYPENAME")))
            if ($c -like "*/$fy") { $p = $c.Split("/")[0]; $v = 0; if ([int]::TryParse($p, [ref]$v)) { if ($v -gt $lastN) { $lastN = $v } } }
        }
    }
    return @{ parties = $parties; items = $items; sales = $sales; lastN = $lastN; fy = $fy; stock = $stock }
}

# TallyPurchase.tpReadPurchases: this year's purchase vouchers
function Read-Purchases {
    $r = Post-Tally (Coll "TPP" "Voucher" "Date,VoucherNumber,VoucherTypeName,PartyLedgerName,Reference,Narration,GUID,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount,AllInventoryEntries.StockItemName,AllInventoryEntries.ActualQty,AllInventoryEntries.Rate,AllInventoryEntries.Discount,AllInventoryEntries.Amount" "`$`$IsPurchase:`$VoucherTypeName" ("<SVFROMDATE>" + (FY-From) + "</SVFROMDATE><SVTODATE>" + (FY-To) + "</SVTODATE>")) 180 "purchases"
    if ($null -eq $r) { throw "Tally did not answer (purchases)" }
    $rows = New-Object System.Collections.ArrayList; $maxNo = 0; $vt = @{}
    foreach ($n in (To-Doc $r).SelectNodes("//VOUCHER")) {
        $party = Tx $n "PARTYLEDGERNAME"; $amt = 0
        foreach ($x in $n.SelectNodes("ALLLEDGERENTRIES.LIST")) { if ([string]::Equals((Tx $x "LEDGERNAME"), $party, [StringComparison]::OrdinalIgnoreCase)) { $amt = Num (Tx $x "AMOUNT"); break } }
        $ln = @()
        foreach ($x in $n.SelectNodes("ALLINVENTORYENTRIES.LIST")) {
            $ln += ((Tx $x "STOCKITEMNAME").Replace("|", "/") + "|" + (Fmt (Num (FirstWord (Tx $x "ACTUALQTY")))) + "|" + (Fmt (Num (Before-Slash (Tx $x "RATE")))) + "|" + (Fmt (Num (Tx $x "DISCOUNT"))) + "|" + (Fmt ([math]::Abs((Num (Tx $x "AMOUNT"))))))
        }
        $v = Tx $n "VOUCHERNUMBER"; $vn = 0
        if ([int]::TryParse($v, [ref]$vn)) { if ($vn -gt $maxNo) { $maxNo = $vn } }
        $narr = Tx $n "NARRATION"; $app = ""
        $m = [regex]::Match($narr, '\[APP ([^\]]*)\]'); if ($m.Success) { $app = $m.Groups[1].Value }
        if ($narr.Length -gt 250) { $narr = $narr.Substring(0, 250) }
        $vt[(Tx $n "GUID")] = (Tx $n "VOUCHERTYPENAME")
        [void]$rows.Add(@((Tx $n "GUID"), $v, (Tx $n "DATE"), $party, (Tx $n "REFERENCE"), [math]::Abs($amt), $narr, $app, ($ln -join "~^~")))
    }
    $cred = New-Object System.Collections.ArrayList
    $r = Post-Tally (Coll "TPL" "Ledger" "Name,Parent,PartyGSTIN,LedStateName" "`$`$IsBelongsTo:`$`$GroupSundryCreditors") 60 "creditors"
    if ($null -ne $r) { foreach ($n in (To-Doc $r).SelectNodes("//LEDGER")) { $nm = NameOf $n; if ($nm -ne "") { [void]$cred.Add(@($nm, (Tx $n "PARTYGSTIN").ToUpper(), (Tx $n "LEDSTATENAME"))) } } }
    return @{ rows = $rows; maxNo = $maxNo; cred = $cred; vt = $vt }
}

# numbers written the way Excel's Str$ writes them (no thousands separator, "." for decimals)
function Fmt([double]$v) { return $v.ToString("0.##########", [System.Globalization.CultureInfo]::InvariantCulture) }

# SalesRead.TpReadSales: sale vouchers with items, ledgers and the buyer / transport / e-way details
function Read-Sales {
    $fetch = "Date,VoucherNumber,VoucherTypeName,PartyLedgerName,Reference,ReferenceDate,Narration,GUID,PartyGSTIN,StateName,PlaceOfSupply,BasicBuyerAddress,PartyPinCode,BasicShippedBy,BasicShipVesselNo,BillOfLadingNo,BillOfLadingDate,BasicFinalDestination,BasicShipDocumentNo,BasicOrderRef,EWayBillDetails.*,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount,AllInventoryEntries.StockItemName,AllInventoryEntries.ActualQty,AllInventoryEntries.Rate,AllInventoryEntries.Discount,AllInventoryEntries.Amount,AllInventoryEntries.BasicUserDescription"
    $r = Post-Tally (Coll "TPS" "Voucher" $fetch "`$`$IsSales:`$VoucherTypeName" ("<SVFROMDATE>" + (FY-From) + "</SVFROMDATE><SVTODATE>" + (FY-To) + "</SVTODATE>")) 180 "sales"
    if ($null -eq $r) { throw "Tally did not answer (sales)" }
    $out = New-Object System.Collections.ArrayList
    foreach ($n in (To-Doc $r).SelectNodes("//VOUCHER")) {
        $party = Tx $n "PARTYLEDGERNAME"; $amt = 0; $lg = @(); $ln = @()
        foreach ($x in $n.SelectNodes("ALLLEDGERENTRIES.LIST")) {
            $nm = Tx $x "LEDGERNAME"
            if ([string]::Equals($nm, $party, [StringComparison]::OrdinalIgnoreCase) -and $amt -eq 0) { $amt = Num (Tx $x "AMOUNT") }
            elseif ($nm -ne "") { $lg += ($nm.Replace("|", "/") + "|" + (Fmt (Num (Tx $x "AMOUNT")))) }
        }
        foreach ($x in $n.SelectNodes("ALLINVENTORYENTRIES.LIST")) {
            $ds = @(); foreach ($y in $x.SelectNodes("BASICUSERDESCRIPTION.LIST/BASICUSERDESCRIPTION")) { if ($y.InnerText.Trim() -ne "") { $ds += $y.InnerText.Trim() } }
            $q = Tx $x "ACTUALQTY"
            $ln += ((Tx $x "STOCKITEMNAME").Replace("|", "/") + "|" + (Fmt (Num (FirstWord $q))) + "|" + (Fmt (Num (Before-Slash (Tx $x "RATE")))) + "|" + (Fmt (Num (Tx $x "DISCOUNT"))) + "|" + (Fmt ([math]::Abs((Num (Tx $x "AMOUNT"))))) + "|" + (($ds -join " / ").Replace("|", "/").Replace("~^~", " ")) + "|" + (LastWord $q))
        }
        $ad = @(); foreach ($y in $n.SelectNodes("BASICBUYERADDRESS.LIST/BASICBUYERADDRESS")) { if ($y.InnerText.Trim() -ne "") { $ad += $y.InnerText.Trim() } }
        $e = "EWAYBILLDETAILS.LIST/"; $t = $e + "TRANSPORTDETAILS.LIST/"
        $meta = [string]::Join("~^~", [string[]]@(("gstin=" + (Tx $n "PARTYGSTIN")), ("state=" + (Tx $n "STATENAME")), ("pos=" + (Tx $n "PLACEOFSUPPLY")), ("addr=" + ($ad -join ", ")), ("pin=" + (Tx $n "PARTYPINCODE")),
            ("refdate=" + (Tx $n "REFERENCEDATE")), ("shipby=" + (Tx $n "BASICSHIPPEDBY")), ("vehicle=" + (Tx $n "BASICSHIPVESSELNO")), ("lr=" + (Tx $n "BILLOFLADINGNO")), ("lrdate=" + (Tx $n "BILLOFLADINGDATE")),
            ("dest=" + (Tx $n "BASICFINALDESTINATION")), ("dispdoc=" + (Tx $n "BASICSHIPDOCUMENTNO")), ("order=" + (Tx $n "BASICORDERREF")),
            ("eway=" + (Tx $n ($e + "BILLNUMBER"))), ("ewaydate=" + (Tx $n ($e + "BILLDATE"))), ("ewgen=" + (Tx $n ($e + "UPDATEDDATE"))), ("ewvalid=" + (Tx $n ($e + "VALIDUPTO"))),
            ("ewdist=" + (Tx $n ($t + "DISTANCE"))), ("ewmode=" + (Tx $n ($t + "TRANSPORTMODE"))), ("ewtid=" + (Tx $n ($t + "TRANSPORTERID"))), ("ewtname=" + (Tx $n ($t + "TRANSPORTERNAME"))), ("ewveh=" + (Tx $n ($t + "VEHICLENUMBER"))),
            ("ewsub=" + (Tx $n ($e + "SUBTYPE"))), ("ewfromaddr=" + (Tx $n ($e + "CONSIGNORADDRESS.LIST/CONSIGNORADDRESS"))), ("ewfromplace=" + (Tx $n ($e + "CONSIGNORPLACE"))), ("ewfrompin=" + (Tx $n ($e + "CONSIGNORPINCODE"))), ("ewfromst=" + (Tx $n ($e + "SHIPPEDFROMSTATE"))),
            ("ewtoaddr=" + (Tx $n ($e + "CONSIGNEEADDRESS.LIST/CONSIGNEEADDRESS"))), ("ewtoplace=" + (Tx $n ($e + "CONSIGNEEPLACE"))), ("ewtopin=" + (Tx $n ($e + "CONSIGNEEPINCODE"))), ("ewtost=" + (Tx $n ($e + "SHIPPEDTOSTATE")))))
        $narr = Tx $n "NARRATION"; if ($narr.Length -gt 400) { $narr = $narr.Substring(0, 400) }
        [void]$out.Add([ordered]@{ guid = (Tx $n "GUID"); vno = (Tx $n "VOUCHERNUMBER"); vdate = (Tx $n "DATE"); party = $party; ref = (Tx $n "REFERENCE"); amount = [math]::Abs($amt); narration = $narr; lines = ($ln -join "~^~"); ledgers = ($lg -join "~^~"); vtype = (Tx $n "VOUCHERTYPENAME"); meta = $meta.Replace("|", "/") })
    }
    return $out
}

# PartyLedgers.PlRead: customers and suppliers with balances, voucher types, this year's party entries
function Read-Ledgers {
    $pty = @{}; $parties = New-Object System.Collections.ArrayList
    foreach ($g in @("D", "C")) {
        $f = "`$`$IsBelongsTo:`$`$GroupSundryDebtors"; if ($g -eq "C") { $f = "`$`$IsBelongsTo:`$`$GroupSundryCreditors" }
        $r = Post-Tally (Coll ("PLP" + $g) "Ledger" "Name,Parent,OpeningBalance,ClosingBalance,PartyGSTIN" $f) 90 ("parties-" + $g)
        if ($null -eq $r) { throw "Tally did not answer (parties)" }
        foreach ($n in (To-Doc $r).SelectNodes("//LEDGER")) {
            $nm = NameOf $n
            if ($nm -ne "" -and -not $pty.ContainsKey($nm.ToUpper())) {
                $pty[$nm.ToUpper()] = $g
                [void]$parties.Add(@($nm, $g, [math]::Round(-(Num (FirstWord (Tx $n "OPENINGBALANCE"))), 2), [math]::Round(-(Num (FirstWord (Tx $n "CLOSINGBALANCE"))), 2), (Tx $n "PARTYGSTIN").ToUpper(), (Tx $n "PARENT")))
            }
        }
    }
    if ($parties.Count -eq 0) { throw "no customers or suppliers came back from Tally" }
    $vt = @{}; $vtNames = @()
    $r = Post-Tally (Coll "PLT" "VoucherType" "Name,Parent") 30 "vouchertypes"
    if ($null -ne $r) { foreach ($n in (To-Doc $r).SelectNodes("//VOUCHERTYPE")) { $nm = NameOf $n; if ($nm -ne "") { $vt[$nm.ToUpper()] = Tx $n "PARENT"; $vtNames += $nm } } }
    $base = {
        param($typ)
        $b = $typ; $k = 0
        while ($vt.ContainsKey($b.ToUpper()) -and $k -lt 6) { $p = $vt[$b.ToUpper()]; if ($p -eq "" -or [string]::Equals($p, $b, [StringComparison]::OrdinalIgnoreCase)) { break }; $b = $p; $k++ }
        return $b
    }
    $vtypes = [ordered]@{}; foreach ($nm in $vtNames) { $vtypes[$nm] = (& $base $nm) }
    $r = Post-Tally (Coll "PLV" "Voucher" "Date,VoucherNumber,VoucherTypeName,Reference,Narration,GUID,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount" "NOT `$IsCancelled AND NOT `$IsOptional" ("<SVFROMDATE>" + (FY-From) + "</SVFROMDATE><SVTODATE>" + (FY-To) + "</SVTODATE>")) 300 "party-vouchers"
    if ($null -eq $r) { throw "Tally did not answer (vouchers)" }
    $rows = New-Object System.Collections.ArrayList
    foreach ($n in (To-Doc $r).SelectNodes("//VOUCHER")) {
        $typ = Tx $n "VOUCHERTYPENAME"; $narr = Tx $n "NARRATION"; if ($narr.Length -gt 160) { $narr = $narr.Substring(0, 160) }
        foreach ($x in $n.SelectNodes("ALLLEDGERENTRIES.LIST")) {
            $nm = Tx $x "LEDGERNAME"
            if ($nm -ne "" -and $pty.ContainsKey($nm.ToUpper())) { [void]$rows.Add(@((Tx $n "DATE"), $typ, (Tx $n "VOUCHERNUMBER"), $nm, [math]::Round(-(Num (Tx $x "AMOUNT")), 2), (Tx $n "REFERENCE"), $narr, (Tx $n "GUID"))) }
        }
    }
    return @{ parties = $parties; vtypes = $vtypes; rows = $rows }
}

# ---------------------------------------------------------------- JSON out
# ---- step 2, dry run: what the helper WOULD do with the invoice files; nothing is posted or moved (7-Dec-2026) ----
# ported from Excel TallyLink InvoicesToTally / tlVouchers / tlInTally
function Tag([string]$s, [string]$t) { $p = $s.IndexOf("<$t>"); if ($p -lt 0) { return "" }; $q = $s.IndexOf("</$t>", $p); if ($q -lt 0) { return "" }; return $s.Substring($p + $t.Length + 2, $q - $p - $t.Length - 2) }
function Voucher-Keys([string]$xml) {
    $keys = New-Object System.Collections.ArrayList
    $p = $xml.IndexOf("<VOUCHER ")
    while ($p -ge 0) { $q = $xml.IndexOf("</VOUCHER>", $p); if ($q -lt 0) { break }
        $blk = $xml.Substring($p, $q - $p); [void]$keys.Add(@((Tag $blk "VOUCHERNUMBER"), (Tag $blk "REFERENCE"))); $p = $xml.IndexOf("<VOUCHER ", $q) }
    return ,$keys
}
# already in Tally? by invoice number (sales vouchers), else by the app number. "" = not there; $null = Tally did not answer
function In-Tally([string]$vno, [string]$ref) {
    $fy = FY-Short; $y = 2000 + [int]$fy.Substring(0, 2)
    if ($vno -ne "") { $f = '$VoucherNumber = "' + $vno.Replace('"', '') + '" AND ($VoucherTypeName = "SALE" OR $$IsSales:$VoucherTypeName)' }
    else { $f = '$Reference = "' + $ref.Replace('"', '') + '"' }
    $r = Post-Tally (Coll "TLR" "Voucher" "VoucherNumber,Reference,VoucherTypeName,PartyLedgerName" (X-Esc $f) ("<SVFROMDATE>" + ($y - 1) + "0401</SVFROMDATE><SVTODATE>" + ($y + 1) + "0331</SVTODATE>")) 60
    if ($null -eq $r) { return $null }
    $d = To-Doc $r; if ($null -eq $d) { return $null }
    foreach ($n in $d.SelectNodes("//VOUCHER")) { $v = Tx $n "VOUCHERNUMBER"; if ($v -ne "") { return ($v + " (" + (Tx $n "PARTYLEDGERNAME") + ")|" + (Tx $n "REFERENCE")) } }
    return ""
}

# ---- step 2b, dry run: invoice UPDATES (ported from Excel TallyAlter InvUpdatesToTally / taCount, 9-Dec-2026) ----
# how many sales vouchers carry this number (last, this and next year's dates); -1 = Tally did not answer
function Count-Sales([string]$vno) {
    $fy = FY-Short; $y = 2000 + [int]$fy.Substring(0, 2)
    $f = '$VoucherNumber = "' + $vno.Replace('"', '') + '" AND ($VoucherTypeName = "SALE" OR $$IsSales:$VoucherTypeName)'
    $r = Post-Tally (Coll "TAC" "Voucher" "VoucherNumber,VoucherTypeName" (X-Esc $f) ("<SVFROMDATE>" + ($y - 1) + "0401</SVFROMDATE><SVTODATE>" + ($y + 1) + "0331</SVTODATE>")) 60
    if ($null -eq $r) { return -1 }
    $d = To-Doc $r; if ($null -eq $d) { return -1 }
    $n = 0
    foreach ($v in $d.SelectNodes("//VOUCHER")) { if ((Tx $v "VOUCHERNUMBER") -eq $vno) { $n++ } }
    return $n
}
# the value of an attribute on the first <VOUCHER ...> tag (Excel taAttr)
function Voucher-Attr([string]$xml, [string]$attr) {
    $p = $xml.IndexOf("<VOUCHER "); if ($p -lt 0) { return "" }
    $e = $xml.IndexOf(">", $p); $q = $xml.IndexOf(" " + $attr + '="', $p)
    if ($q -lt 0 -or $q -gt $e) { return "" }
    $q += $attr.Length + 3; $z = $xml.IndexOf('"', $q); if ($z -lt 0) { return "" }
    return $xml.Substring($q, $z - $q)
}

# ---- step 2b, dry run: purchase bills typed on the phones (ported from Excel TallyPurchase TpImport + TpRun, 9-Dec-2026) ----
# The helper reads the phones' entries itself (app\entries). Excel's app_tally (in tally-data.json) is used only to compare,
# and so that a bill Excel posted once is never posted again, even if its voucher was deleted since.
function PNorm([string]$s) { $o = [regex]::Replace($s.ToUpper(), '[^A-Z0-9]', ''); $o = [regex]::Replace($o, '^0+(?=.)', ''); return $o }
function PDate([string]$s) { $s = $s.Replace("-", ""); if ($s.Length -ge 8) { try { return [datetime]::ParseExact($s.Substring(0, 8), "yyyyMMdd", $null) } catch { } }; return $null }
function Str($v) { if ($null -eq $v) { return "" }; return ([string]$v).Trim() }
function Read-TallyEntries {
    $dir = Join-Path $AppDir "entries"
    $list = New-Object System.Collections.ArrayList
    if (-not (Test-Path -LiteralPath $dir)) { return ,$list }
    foreach ($fi in (Get-ChildItem -LiteralPath $dir -Filter "*.json" -File)) {
        $t = [System.IO.File]::ReadAllText($fi.FullName, [System.Text.Encoding]::UTF8)
        if ($t -notmatch '"type"\s*:\s*"(chem_purchase|purchase_decision|tally_delete)"') { continue }
        try { $e = $t | ConvertFrom-Json } catch { continue }
        if ((Str $e.status) -eq "cancelled") { continue }
        $e | Add-Member -NotePropertyName id -NotePropertyValue $fi.BaseName -Force
        [void]$list.Add($e)
    }
    return ,@($list | Sort-Object { Str $_.created_at })
}

# ---- step 2b, dry run: the phones' "Sync with Excel and Tally now" button (ExcelNow.bas) ----
function Dry-SyncNow {
    $f = Join-Path (Split-Path $AppDir -Parent) "excel-now.txt"
    if (-not (Test-Path -LiteralPath $f)) { return "" }
    $asked = ""; try { $asked = ([System.IO.File]::ReadAllText($f)).Trim() } catch { }
    return ("a phone asked for a sync now (" + $asked + "): the helper would read Tally at once and answer in excel-now-done.json")
}

# ---- step 2b: Tally watch (Excel TallyWatch): a warning when Tally can't be reached, kept in helper-status.json ----
function Tally-Warning([bool]$answering) {
    $running = $false; try { $running = (@(Get-Process -Name "tally" -ErrorAction SilentlyContinue).Count -gt 0) } catch { }
    $n = 0; $u = 0; $b = 0
    if (Test-Path -LiteralPath $InvDir) {
        $n = @(Get-ChildItem -LiteralPath $InvDir -File | Where-Object { $_.Name -like "tally-sales-*" -and ($_.Name.ToLower().EndsWith(".xml") -or $_.Name.ToLower().EndsWith(".xml.txt")) }).Count
        $u = @(Get-ChildItem -LiteralPath $InvDir -File | Where-Object { $_.Name -like "tally-update-*" -and ($_.Name.ToLower().EndsWith(".xml") -or $_.Name.ToLower().EndsWith(".xml.txt")) }).Count
    }
    try { $all = Read-TallyEntries; $wst = $(if ($Live) { Load-PState $all } else { Seed-PState $all }); [void](Import-PEntries $wst $all $null); $b = @($wst.rows.Values | Where-Object { $_.state -eq "WAITING" -or $_.state -eq "DELETE_WAIT" }).Count } catch { }
    $w = @()
    if ($n -gt 0) { $w += ([string]$n + " invoice file(s)") }
    if ($u -gt 0) { $w += ([string]$u + " invoice update(s)") }
    if ($b -gt 0) { $w += ([string]$b + " purchase item(s) from the phones") }
    $waiting = $w -join ", "
    if ($answering) { return "" }
    if ($running) { return ("Tally is open but its connection (port 9000) is not answering. In Tally: F1 Help > Settings > Connectivity > Client/Server, press Enter on each line, restart Tally." + $(if ($waiting -ne "") { " Waiting: " + $waiting + "." } else { "" })) }
    if ($waiting -ne "") { return ("Tally is closed, and these wait for it: " + $waiting + ". Open Tally with S. S. International.") }
    return ""
}

# =============================================================================================
#  Step 3 (10-Dec-2026): the helper POSTS, in place of Excel. Only when the mode is "live":
#  helper\mode.txt holding the word live (or -Mode live). In shadow mode the very same code runs
#  but every post, delete and file move is skipped and reported as "would ..." in dryrun.json.
# =============================================================================================
function XV($doc, [string]$name) { if ($null -eq $doc) { return "" }; $x = $doc.SelectSingleNode("//" + $name); if ($null -eq $x) { return "" }; return ([string]$x.InnerText).Trim() }
# Tally's answer to an import: how many made / changed / deleted, and its error lines
function Tally-Reply([string]$resp) {
    $d = $null; try { $d = To-Doc $resp } catch { }
    $o = @{ created = 0; altered = 0; deleted = 0; errors = 0; err = ""; known = $false }
    if ($null -eq $d) { $o.err = $resp.Substring(0, [math]::Min(200, $resp.Length)); return $o }
    $o.created = [int](Num (XV $d "CREATED")); $o.altered = [int](Num (XV $d "ALTERED")); $o.deleted = [int](Num (XV $d "DELETED"))
    $o.errors = [int](Num (XV $d "ERRORS")) + [int](Num (XV $d "EXCEPTIONS"))
    $o.known = ($null -ne $d.SelectSingleNode("//CREATED") -or $null -ne $d.SelectSingleNode("//DELETED") -or $null -ne $d.SelectSingleNode("//ALTERED"))
    $e = @(); foreach ($x in $d.SelectNodes("//LINEERROR")) { $e += ([string]$x.InnerText).Trim() }
    $o.err = ($e -join "; ")
    return $o
}
# a file the app made goes to XML DATA\Done or XML DATA\Refused (with a note why), as Excel's tlMoveDone / tlMoveRefused
function Move-InvFile([string]$path, [string]$sub, [string]$why) {
    $dn = Join-Path $InvDir $sub; if (-not (Test-Path -LiteralPath $dn)) { New-Item -ItemType Directory -Path $dn | Out-Null }
    $base = Split-Path $path -Leaf; $tgt = Join-Path $dn $base; $i = 0
    while (Test-Path -LiteralPath $tgt) { $i++; $tgt = Join-Path $dn ((Get-Date).ToString("yyyyMMdd-HHmmss") + "-" + $i + "-" + $base) }
    Move-Item -LiteralPath $path -Destination $tgt
    if ($why -ne "") { [System.IO.File]::WriteAllText($tgt + ".error.txt", (Get-Date).ToString("dd-MMM-yyyy HH:mm") + "  " + $why, $Utf8) }
}
function Inv-Files([string]$prefix) {
    if (-not (Test-Path -LiteralPath $InvDir)) { return @() }
    return @(Get-ChildItem -LiteralPath $InvDir -File | Where-Object { $_.Name -like ($prefix + "*") -and ($_.Name.ToLower().EndsWith(".xml") -or $_.Name.ToLower().EndsWith(".xml.txt")) } | Sort-Object Name)
}

# ---- invoices the app made (TallyLink InvoicesToTally) ----
function Invoice-Round([bool]$live) {
    $out = New-Object System.Collections.ArrayList
    foreach ($fi in (Inv-Files "tally-sales-")) {
        $xml = [System.IO.File]::ReadAllText($fi.FullName, [System.Text.Encoding]::UTF8)
        $act = ""; $why = ""; $keys = @()
        if ($xml.IndexOf("<ENVELOPE>", [StringComparison]::OrdinalIgnoreCase) -lt 0 -or $xml.IndexOf("<VOUCHER", [StringComparison]::OrdinalIgnoreCase) -lt 0) { $act = "refuse"; $why = "not an invoice file" }
        else {
            $have = @(); $clash = ""; $noAnswer = $false; $keys = Voucher-Keys $xml   # an ArrayList of (number, app ref); not wrapped in @(), which would nest it
            foreach ($k in $keys) {
                $e = In-Tally $k[0] $k[1]
                if ($null -eq $e) { $noAnswer = $true; continue }
                if ($e -ne "") { $pp = $e.Split("|"); if ($pp[1] -eq $k[1]) { $have += ("invoice " + $pp[0]) } else { $clash += (" Invoice no " + $k[0] + " is already used in Tally by " + $pp[0] + ": change the Tally invoice no on " + $k[1] + " in the app and make the file again.") } }
            }
            if ($noAnswer) { $act = "wait"; $why = "Tally did not answer the duplicate check" }
            elseif ($clash -ne "") { $act = "refuse"; $why = $clash.Trim() }
            elseif ($have.Count -gt 0) { $act = "done"; $why = "already in Tally (" + ($have -join ", ") + ")" }
            else { $act = "post"; $why = "would send to Tally, then move to Done" }
        }
        if ($live) {
            if ($act -eq "refuse") { Move-InvFile $fi.FullName "Refused" $why; $act = "refused" }
            elseif ($act -eq "done") { Move-InvFile $fi.FullName "Done" ""; $act = "moved to Done" }
            elseif ($act -eq "post") {
                $resp = Post-Tally $xml 120
                if ($null -eq $resp) { $act = "wait"; $why = "Tally did not answer; the file waits" }
                else {
                    $rp = Tally-Reply $resp
                    if ($rp.errors -eq 0 -and $rp.created -gt 0) {
                        $got = @(); foreach ($k in $keys) { $e = In-Tally $k[0] $k[1]; if ($null -ne $e -and $e -ne "") { $got += $e.Split("|")[0].Split(" (")[0] } }
                        Move-InvFile $fi.FullName "Done" ""; $act = "posted"; $why = "entered in Tally" + $(if ($got.Count -gt 0) { " as invoice " + ($got -join ", ") } else { "" })
                        $script:Changed = $true
                    } else {
                        $why = "Tally refused it. " + $(if ($rp.err -ne "") { $rp.err } else { $resp.Substring(0, [math]::Min(200, $resp.Length)) })
                        Move-InvFile $fi.FullName "Refused" $why; $act = "refused"
                    }
                }
            }
        }
        [void]$out.Add([ordered]@{ file = $fi.Name; action = $act; detail = $why })
    }
    return ,$out
}

# ---- invoice changes (TallyAlter InvUpdatesToTally) ----
function Update-Round([bool]$live) {
    $out = New-Object System.Collections.ArrayList
    foreach ($fi in (Inv-Files "tally-update-")) {
        $xml = [System.IO.File]::ReadAllText($fi.FullName, [System.Text.Encoding]::UTF8)
        $vno = Voucher-Attr $xml "TAGVALUE"; $act = ""; $why = ""
        if ($vno -eq "" -or $xml.IndexOf('ACTION="Alter"', [StringComparison]::OrdinalIgnoreCase) -lt 0) { $act = "refuse"; $why = "not an update file" }
        else {
            $n = Count-Sales $vno
            if ($n -lt 0) { $act = "wait"; $why = "Tally did not answer" }
            elseif ($n -ne 1) { $act = "refuse"; $why = ("invoice " + $vno + " is in Tally " + $n + " times, expected once, so it was NOT changed. Fix in Tally by hand.") }
            else { $act = "alter"; $why = ("would change invoice " + $vno + " in Tally, check it is still there once, then move the file to Done") }
        }
        if ($live) {
            if ($act -eq "refuse") { Move-InvFile $fi.FullName "Refused" $why; $act = "refused" }
            elseif ($act -eq "alter") {
                $resp = Post-Tally $xml 120
                if ($null -eq $resp) { $act = "wait"; $why = "Tally did not answer; the file waits" }
                else {
                    $rp = Tally-Reply $resp; $n1 = Count-Sales $vno
                    if ($n1 -ne 1) { $why = ("CHECK TALLY NOW: after the update invoice " + $vno + " is in Tally " + $n1 + " times (created " + $rp.created + "). Delete the extra copy in Tally."); Move-InvFile $fi.FullName "Refused" $why; $act = "refused"; $script:Changed = $true }
                    elseif ($rp.errors -eq 0 -and $rp.altered -gt 0) { Move-InvFile $fi.FullName "Done" ""; $act = "altered"; $why = ("invoice " + $vno + " changed in Tally"); $script:Changed = $true }
                    else { $why = "Tally refused it. " + $(if ($rp.err -ne "") { $rp.err } else { $resp.Substring(0, [math]::Min(200, $resp.Length)) }); Move-InvFile $fi.FullName "Refused" $why; $act = "refused" }
                }
            }
        }
        [void]$out.Add([ordered]@{ file = $fi.Name; action = $act; detail = $why })
    }
    return ,$out
}

# ---- purchase bills typed on the phones (TallyPurchase TpImport + TpRun), with the helper's own record of each bill ----
# The record (helper-out\purchase-state.json) is what Excel kept in its app_tally table. In shadow mode it is made
# afresh from Excel's app_tally every run and thrown away; in live mode it is kept, starting from Excel's.
$PCols = @("entry_id", "kind", "party", "ref", "vdate", "total", "state", "vno", "guid", "dup", "msg", "choice", "posted_at", "updated_at")
function PRow($h) { $o = [ordered]@{}; foreach ($c in $PCols) { $o[$c] = $h[$c] }; $o["created_at"] = $h["created_at"]; return $o }
function Seed-PState($ents) {
    $st = @{ rows = [ordered]@{}; imported = @{} }
    $td = Read-JsonFile (Join-Path $AppDir "tally-data.json")
    if ($null -ne $td -and $null -ne $td.tables.app_tally) {
        $c = @($td.tables.app_tally.cols)
        foreach ($r in $td.tables.app_tally.rows) { $h = @{}; for ($i = 0; $i -lt $c.Count; $i++) { $h[$c[$i]] = $r[$i] }; if ($null -eq $h["created_at"]) { $h["created_at"] = [string]$h["updated_at"] }; $st.rows[[string]$h.entry_id] = $h }
    }
    # what Excel has already taken: a bill it has a row for; a decision its bill already shows; a delete it has a row for
    foreach ($e in $ents) {
        $t = Str $e.type; $d = $e.data
        if ($t -eq "chem_purchase" -and $st.rows.Contains($e.id)) { $st.imported[$e.id] = 1 }
        elseif ($t -eq "purchase_decision") { $b = $st.rows[(Str $d.entry)]; if ($null -ne $b -and (Str $b.choice).ToLower() -eq (Str $d.choice).ToLower()) { $st.imported[$e.id] = 1 } }
        elseif ($t -eq "tally_delete" -and $st.rows.Contains("del-" + (Str $d.guid))) { $st.imported[$e.id] = 1 }
    }
    return $st
}
function Load-PState($ents) {
    $f = Join-Path $OutDir "purchase-state.json"
    $o = Read-JsonFile $f
    if ($null -eq $o) { return (Seed-PState $ents) }
    $st = @{ rows = [ordered]@{}; imported = @{} }
    foreach ($r in $o.rows) { $h = @{}; foreach ($p in $r.PSObject.Properties) { $h[$p.Name] = $p.Value }; $st.rows[[string]$h.entry_id] = $h }
    foreach ($i in $o.imported) { $st.imported[[string]$i] = 1 }
    return $st
}
function Save-PState($st) {
    Write-Text (Join-Path $OutDir "purchase-state.json") (J ([ordered]@{ at = (Now-Text); rows = @($st.rows.Values | ForEach-Object { PRow $_ }); imported = @($st.imported.Keys) }))
}
function Add-Del($st, [string]$g, [string]$why, [string]$who, $extra) {
    $g = $g.Trim(); if ($g -eq "") { return }
    $k = "del-" + $g; if ($st.rows.Contains($k)) { return }
    $h = @{ entry_id = $k; kind = "delete"; guid = $g; state = "DELETE_WAIT"; msg = $why; created_at = (Now-Text); updated_at = (Now-Text) }
    if ($null -ne $extra) { foreach ($x in $extra.Keys) { $h[$x] = $extra[$x] } }
    $st.rows[$k] = $h
}
# TpImport: take the phones' purchase entries that are new
function Import-PEntries($st, $ents, $pur) {
    $rep = @(); $nw = Now-Text
    foreach ($e in $ents) {
        if ($st.imported.ContainsKey($e.id)) { continue }
        $t = Str $e.type; $d = $e.data
        if ($t -eq "chem_purchase") {
            if ((Str $d.xml) -eq "" -or (Str $d.party) -eq "") { $st.imported[$e.id] = 1; $rep += ("phone bill " + $e.id + " not taken: the bill has no supplier or no Tally voucher"); continue }
            if (-not $st.rows.Contains($e.id)) { $st.rows[$e.id] = @{ entry_id = $e.id; kind = "purchase"; party = (Str $d.party); ref = (Str $d.ref); vdate = (Str $d.date); total = [double]$d.total; state = "WAITING"; choice = (Str $d.choice); created_at = $nw; updated_at = $nw } }
            foreach ($g in (Str $d.drop).Split(",")) { Add-Del $st $g ("dropped for phone bill " + $e.id) "" $null }
        } elseif ($t -eq "purchase_decision") {
            $tg = Str $d.entry; $ch = (Str $d.choice).ToLower(); $b = $st.rows[$tg]
            if ($null -eq $b) { continue }          # its bill is not taken yet: tried again next time
            $g = Str $b.guid
            # its voucher may be in Tally though this record has no number for it yet (posted, then stopped half way): found by the [APP id]
            if ($g -eq "" -and $null -ne $pur) { foreach ($a in $pur.rows) { if ([string]$a[7] -eq $tg) { $g = [string]$a[0]; break } } }
            if ($ch -eq "tally") { $b.state = "KEPT_TALLY"; $b.choice = "tally"; Add-Del $st $g ("phone bill " + $tg + " posted twice") "" $null }
            elseif ($ch -eq "both") { if ($g -ne "" -or $b.state -eq "POSTED") { $b.state = "POSTED" } else { $b.state = "WAITING" }; $b.choice = "both"; $b.dup = $null }
            elseif ($ch -eq "app") { if ($g -ne "") { $b.state = "POSTED" } else { $b.state = "WAITING" }; $b.choice = "app" }
            elseif ($ch -eq "none") { $b.state = "CANCELLED"; $b.choice = "none"; Add-Del $st $g ("phone bill " + $tg + ": keep none") "" $null }
            else { $st.imported[$e.id] = 1; $rep += ("decision " + $e.id + ": unknown choice " + $ch); continue }
            $b.updated_at = $nw
            foreach ($g2 in (Str $d.drop).Split(",")) { Add-Del $st $g2 ("phone bill " + $tg + ": keep " + $ch) "" $null }
        } elseif ($t -eq "tally_delete") {
            if ((Str $d.guid) -eq "") { $st.imported[$e.id] = 1; continue }
            Add-Del $st (Str $d.guid) (Str $d.why) "" @{ party = (Str $d.party); ref = (Str $d.ref); vno = (Str $d.vno) }
        }
        $st.imported[$e.id] = 1
    }
    return ,$rep
}
function Tp-Env([string]$body) {
    return ("<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>" + (X-Esc $Company) + "</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>" + $body + "</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>")
}
# TpDeleteVoucher: Tally takes a delete in different shapes on different releases; try each until the voucher is gone
function Delete-Voucher([string]$guid, $pur) {
    $a = $null; foreach ($x in $pur.rows) { if ([string]$x[0] -eq $guid) { $a = $x; break } }
    if ($null -eq $a) { return @{ ok = $true; msg = "not in Tally (already deleted?)"; pur = $pur } }
    $vno = [string]$a[1]; $vd = [string]$a[2]; $vt = [string]$pur.vt[$guid]; if ($vt -eq "") { $vt = "Purchase" }
    $dt = PDate $vd; $dd = ""; if ($null -ne $dt) { $dd = $dt.ToString("dd-MMM-yyyy", [System.Globalization.CultureInfo]::InvariantCulture) }
    $tries = @(
        ('<VOUCHER DATE="' + $dd + '" TAGNAME="Voucher Number" TAGVALUE="' + (X-Esc $vno) + '" VCHTYPE="' + $vt + '" ACTION="Delete"><HASCASHFLOW>No</HASCASHFLOW></VOUCHER>'),
        ('<VOUCHER REMOTEID="' + $guid + '" VCHTYPE="' + $vt + '" ACTION="Delete"><DATE>' + $vd + '</DATE><VOUCHERTYPENAME>' + $vt + '</VOUCHERTYPENAME><VOUCHERNUMBER>' + (X-Esc $vno) + '</VOUCHERNUMBER></VOUCHER>'),
        ('<VOUCHER DATE="' + $vd + '" TAGNAME="Voucher Number" TAGVALUE="' + (X-Esc $vno) + '" VCHTYPE="' + $vt + '" ACTION="Delete"><HASCASHFLOW>No</HASCASHFLOW></VOUCHER>'))
    $e = ""; $gone = $false
    foreach ($t in $tries) {
        $resp = Post-Tally (Tp-Env ('<TALLYMESSAGE xmlns:UDF="TallyUDF">' + $t + '</TALLYMESSAGE>')) 60
        if ($null -eq $resp) { return @{ ok = $false; msg = "Tally did not answer."; pur = $pur } }
        $e = (Tally-Reply $resp).err
        $pur = Read-Purchases
        $gone = $true; foreach ($x in $pur.rows) { if ([string]$x[0] -eq $guid) { $gone = $false; break } }
        if ($gone) { break }
    }
    if (-not $gone) { return @{ ok = $false; msg = ("Tally did not delete voucher " + $vno + " (" + $vd + "): " + $e); pur = $pur } }
    $dm = ""; if ($null -ne $dt) { $dm = $dt.ToString("dd-MMM", [System.Globalization.CultureInfo]::InvariantCulture) }
    return @{ ok = $true; msg = ("voucher " + $vno + " of " + $dm + " deleted"); pur = $pur }
}
# TpRun: deletes, then bills to post, then the bills' numbers from Tally. Returns what it did (or would do).
function Purchase-Round($st, $pur, $ents, [bool]$live) {
    $res = @{ lines = @(); bills = New-Object System.Collections.ArrayList; deletes = New-Object System.Collections.ArrayList; pur = $pur }
    $byId = @{}; foreach ($e in $ents) { $byId[$e.id] = $e }
    $nw = Now-Text
    # 1. vouchers to drop
    foreach ($r in @($st.rows.Values | Where-Object { $_.kind -eq "delete" -and $_.state -eq "DELETE_WAIT" } | Sort-Object { [string]$_.created_at })) {
        $g = [string]$r.guid; $a = $null; foreach ($x in $pur.rows) { if ([string]$x[0] -eq $g) { $a = $x; break } }
        if ($null -ne $a -and -not $live) { [void]$res.deletes.Add([ordered]@{ guid = $g; action = "delete"; detail = ("would delete purchase " + $a[1] + " (" + $a[3] + ", bill " + $a[4] + ", Rs " + $a[5] + "): " + $r.msg) }); continue }
        $dv = @{ ok = $true; msg = "not in Tally (already deleted?)"; pur = $pur }
        if ($null -ne $a) { $dv = Delete-Voucher $g $pur; $pur = $dv.pur; $res.pur = $pur }
        if ($dv.ok) {
            $r.state = "DELETED"; $r.msg = $dv.msg; $r.updated_at = $nw
            foreach ($b in @($st.rows.Values | Where-Object { $_.kind -eq "purchase" -and [string]$_.guid -eq $g })) { $b.state = "CANCELLED"; $b.msg = ("its Tally voucher " + [string]$b.vno + " was deleted"); $b.guid = $null; $b.updated_at = $nw }
            if ($null -ne $a) { $res.lines += ("Tally: " + $dv.msg); [void]$res.deletes.Add([ordered]@{ guid = $g; action = "deleted"; detail = $dv.msg }); $script:Changed = $true }
        } else { $r.msg = ("could not delete: " + $dv.msg); $r.updated_at = $nw; $res.lines += ("Tally: could not delete a voucher: " + $dv.msg); [void]$res.deletes.Add([ordered]@{ guid = $g; action = "failed"; detail = $dv.msg }) }
    }
    # 2. bills to post
    $maxNo = [int]$pur.maxNo
    foreach ($b in @($st.rows.Values | Where-Object { $_.kind -eq "purchase" -and $_.state -eq "WAITING" } | Sort-Object { [string]$_.created_at })) {
        $eid = [string]$b.entry_id; $ch = Str $b.choice; $guid = ""; $dup = @()
        foreach ($a in $pur.rows) {
            if ([string]$a[7] -eq $eid) { $guid = [string]$a[0]; break }
            if ($ch -eq "" -and [string]::Equals([string]$a[3], [string]$b.party, [StringComparison]::OrdinalIgnoreCase)) {
                $ad = PDate ([string]$a[2]); $bd = PDate ([string]$b.vdate)
                $sameRef = ((PNorm ([string]$b.ref)) -ne "" -and (PNorm ([string]$a[4])) -eq (PNorm ([string]$b.ref)))
                $near = ([math]::Abs([double]$a[5] - [double]$b.total) -le 1 -and $null -ne $ad -and $null -ne $bd -and [math]::Abs(($ad - $bd).TotalDays) -le 3)
                if ($sameRef -or $near) { $dup += [string]$a[0] }
            }
        }
        $label = ([string]$b.party + " bill " + [string]$b.ref + " Rs " + [string]$b.total)
        if ($guid -ne "") { $b.state = "POSTED"; $b.guid = $guid; $b.updated_at = $nw; continue }
        if ($dup.Count -gt 0) {
            $b.state = "DUPLICATE"; $b.dup = ($dup -join ","); $b.msg = "the same bill looks to be in Tally already"; $b.updated_at = $nw
            $res.lines += ("Tally: bill " + [string]$b.ref + " of " + [string]$b.party + " looks to be in Tally already - the phone asks which to keep.")
            [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "ask"; detail = "looks to be in Tally already: the phone is asked which to keep" }); continue
        }
        $e = $byId[$eid]; $xml = ""; if ($null -ne $e) { $xml = Str $e.data.xml }
        if ($xml -eq "" -or $xml.IndexOf("{VNO}") -lt 0) { [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "wait"; detail = "its phone entry (with the Tally voucher) is not in the entries folder" }); continue }
        $maxNo++
        if (-not $live) { [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "post"; detail = ("would post as purchase " + $maxNo) }); continue }
        $resp = Post-Tally (Tp-Env ($xml.Replace("{VNO}", [string]$maxNo))) 120
        if ($null -eq $resp) { $maxNo--; $b.msg = "Tally did not answer"; $b.updated_at = $nw; [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "wait"; detail = "Tally did not answer" }); continue }
        $rp = Tally-Reply $resp
        if ($rp.err -eq "" -and $rp.errors -eq 0 -and $rp.created -ge 1) {
            $b.state = "POSTED"; $b.vno = [string]$maxNo; $b.msg = $null; $b.posted_at = $nw; $b.updated_at = $nw; $script:Changed = $true
            $res.lines += ("Tally: purchase " + $maxNo + " made - " + [string]$b.party + " bill " + [string]$b.ref)
            [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "posted"; detail = ("purchase " + $maxNo) })
        } else {
            $maxNo--; $why = $rp.err; if ($why -eq "") { $why = $(if ($rp.errors -gt 0) { "Tally refused it (" + $rp.errors + " error)" } else { "no voucher made" }) }
            $b.state = "ERROR"; $b.msg = ("Tally refused it: " + $why); $b.updated_at = $nw
            $res.lines += ("Tally refused bill " + [string]$b.ref + " of " + [string]$b.party + ": " + $why)
            [void]$res.bills.Add([ordered]@{ entry = $eid; bill = $label; action = "refused"; detail = $why })
        }
    }
    if ($live -and $script:Changed) { $pur = Read-Purchases; $res.pur = $pur }
    # 3. the numbers Tally gave the app's bills, and a posted bill that was also typed in Tally
    foreach ($a in $pur.rows) { $id = [string]$a[7]; if ($id -ne "" -and $st.rows.Contains($id)) { $b = $st.rows[$id]; if ($b.state -in @("POSTED", "DUPLICATE", "KEPT_TALLY")) { $b.guid = [string]$a[0]; $b.vno = [string]$a[1] } } }
    foreach ($b in @($st.rows.Values | Where-Object { $_.kind -eq "purchase" -and $_.state -eq "POSTED" -and (Str $_.choice) -eq "" -and (Str $_.guid) -ne "" })) {
        $dup = @(); foreach ($a in $pur.rows) { if ([string]$a[0] -ne [string]$b.guid -and [string]::Equals([string]$a[3], [string]$b.party, [StringComparison]::OrdinalIgnoreCase) -and (PNorm ([string]$b.ref)) -ne "" -and (PNorm ([string]$a[4])) -eq (PNorm ([string]$b.ref))) { $dup += [string]$a[0] } }
        if ($dup.Count -gt 0) { $b.state = "DUPLICATE"; $b.dup = ($dup -join ","); $b.msg = "the same bill was also typed in Tally" }
    }
    return $res
}

# ---- the phones' "Sync with Excel and Tally now" button (ExcelNow.bas) ----
function SyncNow-File { return (Join-Path (Split-Path $AppDir -Parent) "excel-now.txt") }
function SyncNow-Take {
    $f = SyncNow-File; if (-not (Test-Path -LiteralPath $f)) { return $null }
    $asked = ""; try { $asked = ([System.IO.File]::ReadAllText($f)).Trim() } catch { }
    Remove-Item -LiteralPath $f -Force
    return $asked
}
function SyncNow-Done([string]$asked, [string]$result, [bool]$tally) {
    if ($result.Length -gt 600) { $result = $result.Substring(0, 600) }
    Write-Text (Join-Path $AppDir "excel-now-done.json") (J ([ordered]@{ at = (Now-Text); asked = $asked; tally = $tally; result = $result; by = "helper" }))
}

# ---- attendance: one full copy a day into OneDrive, kept 120 days. The server holds no key to OneDrive: this PC fetches. ----
function Backup-Attendance {
    if (-not (Test-Path -LiteralPath $AttKeyFile)) { return "" }
    if (-not (Test-Path -LiteralPath $AttBackupDir)) { New-Item -ItemType Directory -Path $AttBackupDir -Force | Out-Null }
    $f = Join-Path $AttBackupDir ("attendance-" + (Get-Date).ToString("yyyy-MM-dd") + ".json")
    if (Test-Path -LiteralPath $f) { return "" }
    $key = ([System.IO.File]::ReadAllText($AttKeyFile)).Trim()
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add("X-Backup-Key", $key)
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $text = $wc.DownloadString($AttUrl)
    $o = $text | ConvertFrom-Json
    if (-not $o.made_at -or -not $o.workers) { throw "attendance backup looked wrong" }
    $tmp = $f + ".part"; [System.IO.File]::WriteAllText($tmp, $text, $Utf8); Move-Item -LiteralPath $tmp -Destination $f -Force
    Get-ChildItem -LiteralPath $AttBackupDir -Filter "attendance-*.json" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-120) } | Remove-Item -Force
    return ("attendance backup saved: " + (Split-Path $f -Leaf) + " (" + @($o.workers).Count + " workers, " + @($o.marks).Count + " marks)")
}

function J($v) { return (ConvertTo-Json -InputObject $v -Depth 6 -Compress) }
function Table([string[]]$cols, $rows) { return [ordered]@{ cols = $cols; rows = @($rows) } }

# ---------------------------------------------------------------- one run
# one run at a time: a second one (the PC woke up, a slow Tally) stops at once, so nothing is posted twice
$lockFile = $null
try { $lockFile = [System.IO.File]::Open((Join-Path $env:TEMP "ssi-tally-helper.lock"), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None) } catch { Log "another helper run is still going; this one stops"; exit }
$state = Read-JsonFile (Join-Path $OutDir "helper-state.json")
if ($null -eq $state -or $null -eq $state.PSObject.Properties["lastFull"]) { $state = [pscustomobject]@{ lastFull = "" } }
$due = $Force -or $state.lastFull -eq "" -or ((Get-Date) - [datetime]::ParseExact($state.lastFull, "yyyy-MM-dd HH:mm:ss", $null)).TotalMinutes -ge $EveryMinutes
$p = $null; $pst = $null; $asked = $null; $script:Changed = $false
$status = [ordered]@{ at = (Now-Text); version = $Version; mode = $Mode; tally = $false; company_open = $false; open = @(); warning = ""; results = @() }

try {
    $open = Loaded-Companies
    if ($null -eq $open) { $status.results += "Tally is not answering"; Log "Tally is not answering"; $tw = Get-Date; try { $status.warning = (Tally-Warning $false) } catch { Log ("warning check failed: " + $_.Exception.Message) }; $tws = ((Get-Date) - $tw).TotalSeconds; if ($tws -gt 20) { Log ("warning check took " + [math]::Round($tws) + "s") } }
    else {
        $status.tally = $true; $status.open = $open
        $status.company_open = (@($open | Where-Object { [string]::Equals($_, $Company, [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0)
        if (-not $status.company_open) { $status.results += "$Company is not open in Tally (open: " + ($open -join ", ") + "); waiting"; Log ("waiting: $Company is not open in Tally (open: " + ($open -join ", ") + ")") }
        else {
            # 1. post (live) or practise (shadow): invoices, invoice changes, purchase bills and deletes
            if ($Live) { $asked = SyncNow-Take; if ($null -ne $asked) { $due = $true; Log ("a phone asked for a sync now (" + $asked + ")") } }
            try {
                $inv = Invoice-Round $Live
                $upd = Update-Round $Live
                $ents = Read-TallyEntries
                $p = Read-Purchases
                if ($Live) { $pst = Load-PState $ents } else { $pst = Seed-PState $ents }
                $before = @{}; foreach ($k in $pst.rows.Keys) { $before[$k] = 1 }
                $imp = Import-PEntries $pst $ents $p
                $pr = Purchase-Round $pst $p $ents $Live
                $p = $pr.pur
                if ($Live) { Save-PState $pst }
                $pre = $(if ($Live) { "" } else { "dry run, " })
                $dl = @()
                foreach ($x in $inv) { if ($true) { $dl += ($pre + "invoice file " + $x.file + ": " + $x.action + $(if ($x.detail -ne "") { " - " + $x.detail } else { "" })) } }
                foreach ($x in $upd) { $dl += ($pre + "invoice update " + $x.file + ": " + $x.action + " - " + $x.detail) }
                foreach ($x in $imp) { $dl += ($pre + $x) }
                foreach ($x in @($pr.bills)) { $dl += ($pre + "purchases: " + $x.bill + " -> " + $x.detail) }
                foreach ($x in @($pr.deletes)) { $dl += ($pre + "purchases: " + $x.detail) }
                $new = @(); if (-not $Live) { foreach ($k in $pst.rows.Keys) { if (-not $before.ContainsKey($k) -and $pst.rows[$k].kind -eq "purchase") { $new += ($k + ": not with Excel yet") } } }
                foreach ($x in $new) { $dl += ("dry run differs from Excel: " + $x) }
                if (-not $Live) { $sn = Dry-SyncNow; if ($sn -ne "") { $dl += ("dry run: " + $sn) } }
                $status.results += $dl
                $settled = @($pst.rows.Values | Where-Object { $_.state -notin @("WAITING", "DELETE_WAIT", "DUPLICATE") }).Count
                Write-Text (Join-Path $OutDir $(if ($Live) { "last-round.json" } else { "dryrun.json" })) (J ([ordered]@{ at = (Now-Text); mode = $Mode; note = $(if ($Live) { "posted for real" } else { "dry run: nothing was posted, deleted or moved" }); invoices = @($inv); updates = @($upd); purchases = @($pr.bills); deletes = @($pr.deletes); settled_purchase_items = $settled; differs_from_excel = @($new) }))
                $sig = ($dl -join "`n")
                if ($Live) { foreach ($x in $dl) { if ($x -notlike "*: wait*") { Log $x } } }
                elseif ($sig -ne [string]$state.lastDry) { foreach ($x in $dl) { Log $x }; $state | Add-Member -NotePropertyName lastDry -NotePropertyValue $sig -Force; Write-Text (Join-Path $OutDir "helper-state.json") (J $state) }
            } catch { $r = $(if ($Live) { "posting stopped: " } else { "dry run stopped: " }) + $_.Exception.Message; $status.results += $r; Log $r }
            if ($script:Changed) { $due = $true }
            # 2. read Tally for the app (every 30 minutes, at once after anything was posted, or when a phone asked)
            if ($due) {
                $t0 = Get-Date
                $m = Read-Masters
                if ($null -eq $p) { $p = Read-Purchases }
                $sales = Read-Sales
                $led = Read-Ledgers
                $at = Now-Text
                # chemicals: the names the app knows (from the last tally-data.json), with Tally's rate and closing stock
                $known = Read-JsonFile (Join-Path $AppDir "tally-data.json")
                $chem = New-Object System.Collections.ArrayList
                if ($null -ne $known) { foreach ($c in $known.chemicals) { $nm = [string]$c[0]; $s = $m.stock[$nm.ToUpper()]; if ($null -ne $s) { [void]$chem.Add(@($nm, $s.rate, $s.qty)) } else { [void]$chem.Add(@($nm, $null, 0)) } } }
                $meta = @(@("company", $Company), @("fy", $m.fy), @("last_sale_no", [string]$m.lastN), @("refreshed_at", $at.Substring(0, 16)), @("stock_at", $at), @("purch_at", $at), @("last_purchase_no", [string]$p.maxNo), @("sales_at", $at), @("ledgers_at", $at), @("ledgers_company", $Company))
                # the bills' states: the helper's own in live mode; Excel's while Excel still posts
                if ($Live -and $null -ne $pst) { $appTally = (Table $PCols @($pst.rows.Values | ForEach-Object { $h = $_; ,@($PCols | ForEach-Object { $h[$_] }) })) }
                else { $appTally = $null; if ($null -ne $known -and $null -ne $known.tables.app_tally) { $appTally = $known.tables.app_tally } }
                $sbCols = @("guid", "vno", "vdate", "party", "ref", "amount", "narration", "lines", "ledgers", "vtype", "meta")
                $data = [ordered]@{ at = $at; by = "helper"; chemicals = @($chem); tables = [ordered]@{
                    tally_parties = (Table @("name", "gstin", "state", "address", "pincode") $m.parties)
                    tally_items = (Table @("name", "grp", "unit", "hsn") $m.items)
                    tally_sales = (Table @("vno", "vdate", "party", "ref", "vtype") $m.sales)
                    tally_meta = (Table @("k", "v") $meta)
                    tally_purchases = (Table @("guid", "vno", "vdate", "party", "ref", "amount", "narration", "app_id", "lines") $p.rows)
                    tally_sale_bills = (Table $sbCols @($sales | ForEach-Object { $h = $_; ,@($sbCols | ForEach-Object { $h[$_] }) }))
                    tally_creditors = (Table @("name", "gstin", "state") $p.cred)
                    app_tally = $appTally } }
                Write-Text (Join-Path $DataDir "tally-data.json") (J $data)
                Write-Text (Join-Path $DataDir "tally-sales.json") (J ([ordered]@{ at = $at; rows = @($sales) }))
                Write-Text (Join-Path $DataDir "tally-ledgers.json") (J ([ordered]@{ at = $at; company = $Company; from = (FY-From); vtypes = $led.vtypes; parties = @($led.parties); rows = @($led.rows) }))
                $secs = [math]::Round(((Get-Date) - $t0).TotalSeconds, 1)
                $r = "read Tally in ${secs}s: " + $m.parties.Count + " customers, " + $m.items.Count + " stock items, " + $m.sales.Count + " sales, " + $p.rows.Count + " purchases, " + $p.cred.Count + " suppliers, " + $sales.Count + " sale bills, " + $led.parties.Count + " parties / " + $led.rows.Count + " ledger entries, " + $chem.Count + " chemicals"
                $status.results += $r; Log $r
                $state.lastFull = $at
                Write-Text (Join-Path $OutDir "helper-state.json") (J $state)
            }
        }
    }
} catch {
    $msg = "stopped: " + $_.Exception.Message
    $status.results += $msg; Log $msg
}
if ($Live -and $null -ne $asked) { try { SyncNow-Done $asked (($status.results | Where-Object { $_ -ne "" }) -join " | ") ([bool]$status.tally) } catch { } }
try { $r = Backup-Attendance; if ($r -ne "") { $status.results += $r; Log $r } } catch { $r = "attendance backup failed: " + $_.Exception.Message; $status.results += $r; Log $r }
Write-Text $StatusFile (J $status)
