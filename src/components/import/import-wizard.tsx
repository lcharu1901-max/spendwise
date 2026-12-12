"use client";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Undo2, Upload } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import type { ColumnRole, DateOrder, Mapping } from "@/lib/import/csv";
import type { ImportKind, PlannedRow, RowStatus } from "@/lib/import/plan";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { commitCsvImport, previewCsvImport, undoImport, type ImportPreview, type ImportResult } from "@/server/actions/import";

const STATUS: Record<RowStatus, { label: string; variant: "default" | "neutral" | "success" | "warning" | "outline"; help: string }> = {
  new: { label: "New", variant: "default", help: "Not seen before" },
  refund: { label: "Refund", variant: "success", help: "Money back for a purchase. Shown separately from spend." },
  likely_duplicate: { label: "Likely duplicate", variant: "warning", help: "Matches a transaction you already have" },
  possible_duplicate: { label: "Possible duplicate", variant: "warning", help: "Similar to an existing transaction. Check before importing." },
  transfer: { label: "Transfer", variant: "neutral", help: "Card bill payment, own-account transfer or investment. Importing it would double-count or isn't spending." },
  credit: { label: "Money in", variant: "neutral", help: "Salary, interest or transfers in. SpendWise tracks expenses only, so this is skipped unless it's a refund." },
  imported: { label: "Already imported", variant: "outline", help: "This exact row was imported before" },
};
const TABS: { key: "all" | "selected" | "review" | "skipped"; label: string; match: (r: PlannedRow, sel: boolean) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "selected", label: "Selected", match: (_r, s) => s },
  { key: "review", label: "Needs review", match: (r) => r.status === "likely_duplicate" || r.status === "possible_duplicate" || r.status === "transfer" },
  { key: "skipped", label: "Not selected", match: (_r, s) => !s },
];
const ROLES: { role: ColumnRole; label: string }[] = [
  { role: "date", label: "Date" }, { role: "description", label: "Description" }, { role: "amount", label: "Amount" },
  { role: "debit", label: "Debit / withdrawal" }, { role: "credit", label: "Credit / deposit" }, { role: "drcr", label: "Dr/Cr flag" },
  { role: "reference", label: "Reference" }, { role: "time", label: "Time" },
];
const PAGE = 200;

interface Choice { selected: boolean; kind: ImportKind }

export function ImportWizard({ currency, timezone, paymentMethods }: {
  currency: CurrencyCode; timezone: string; paymentMethods: { id: string; name: string }[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Map<number, Choice>>(new Map());
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("all");
  const [limit, setLimit] = useState(PAGE);
  const [pm, setPm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(ImportResult & { message?: string }) | null>(null);
  const [pending, start] = useTransition();
  const [dragging, setDragging] = useState(false);

  const runPreview = (f: File, overrides?: { mapping?: Mapping; dateOrder?: DateOrder }) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      fd.set("file", f);
      if (overrides?.mapping) fd.set("mapping", JSON.stringify(overrides.mapping));
      if (overrides?.dateOrder) fd.set("dateOrder", overrides.dateOrder);
      const res = await previewCsvImport(null, fd);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const p = res.data!;
      setPreview(p);
      setChoices(new Map(p.rows.map((r) => [r.index, { selected: r.selected, kind: r.kind }])));
      setLimit(PAGE);
    });

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setPreview(null);
    setResult(null);
    runPreview(f);
  };

  const selected = useMemo(() => {
    let n = 0, spend = 0, refunds = 0;
    for (const r of preview?.rows ?? []) {
      const c = choices.get(r.index);
      if (!c?.selected) continue;
      n++;
      if (c.kind === "expense") spend += r.amountPaise;
      else refunds += r.amountPaise;
    }
    return { n, spend, refunds };
  }, [preview, choices]);

  const setChoice = (index: number, patch: Partial<Choice>) =>
    setChoices((m) => new Map(m).set(index, { ...m.get(index)!, ...patch }));

  const commit = () =>
    start(async () => {
      if (!file || !preview) return;
      const fd = new FormData();
      fd.set("file", file);
      fd.set("fileHash", preview.fileHash);
      fd.set("mapping", JSON.stringify(preview.mapping));
      fd.set("dateOrder", preview.dateOrder);
      fd.set("paymentMethodId", pm);
      fd.set("selections", JSON.stringify([...choices].filter(([, c]) => c.selected).map(([index, c]) => ({ index, kind: c.kind }))));
      const res = await commitCsvImport(fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setResult({ ...res.data!, message: res.message });
      toast.success(res.message ?? "Imported");
    });

  const undo = () =>
    start(async () => {
      if (!result?.batchId) return;
      const res = await undoImport(result.batchId);
      if (res.ok) {
        toast.success(res.message ?? "Import undone");
        setResult(null);
        if (file) runPreview(file, preview ? { mapping: preview.mapping, dateOrder: preview.dateOrder } : undefined);
      } else toast.error(res.error);
    });

  if (result) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <CheckCircle2 className="size-8 text-success" />
          <p className="text-base font-medium">{result.message}</p>
          <p className="max-w-md text-[13px] text-muted-foreground">Re-importing the same statement later will skip these rows automatically.</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button asChild><Link href="/transactions?source=csv">View imported</Link></Button>
            <Button variant="secondary" onClick={() => { setResult(null); setPreview(null); setFile(null); }}><FileUp /> Import another</Button>
            {result.batchId && result.imported > 0 && <Button variant="ghost" onClick={undo} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Undo import</Button>}
          </div>
        </CardContent>
      </Card>
    );
  }

  const visible = preview ? preview.rows.filter((r) => TABS.find((t) => t.key === tab)!.match(r, !!choices.get(r.index)?.selected)) : [];
  const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-5">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); }}
            className={cn("flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-4 text-center transition-colors",
              preview ? "py-3 sm:flex-row sm:text-left" : "py-8", dragging && "border-primary bg-primary-soft")}
          >
            <span className="grid size-10 place-items-center rounded-xl border border-border bg-muted/60 text-muted-foreground">
              {pending && !preview ? <Loader2 className="size-[18px] animate-spin" /> : <Upload className="size-[18px]" />}
            </span>
            <div className={cn(preview && "min-w-0 sm:flex-1")}>
              <p className="truncate text-sm font-medium">{file ? file.name : "Drop a statement CSV here"}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {preview ? `${preview.rows.length + preview.errorCount} rows read` : "Bank or credit-card statement export, up to 2 MB / 5,000 rows. Excel files: save as CSV first."}
              </p>
            </div>
            <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" aria-label="Choose CSV file"
              onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()} disabled={pending}>{file ? "Choose another file" : "Choose file"}</Button>
          </div>
          {error && <p role="alert" className="mt-3 flex items-start gap-2 text-[13px] text-danger"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{error}</p>}
          <p className="mt-3 text-xs text-subtle-foreground">The file is read on the server to extract transactions and is not stored.</p>
        </CardContent>
      </Card>

      {preview && (
        <>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Columns</CardTitle>
                <CardDescription>Detected automatically. Change them if something looks wrong.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {ROLES.map(({ role, label }) => (
                <label key={role} className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                  {label}
                  <NativeSelect value={preview.mapping[role] ?? ""} disabled={pending}
                    onChange={(e) => {
                      const mapping: Mapping = { ...preview.mapping };
                      if (e.target.value === "") delete mapping[role];
                      else mapping[role] = Number(e.target.value);
                      if (file) runPreview(file, { mapping, dateOrder: preview.dateOrder });
                    }}>
                    <option value="">—</option>
                    {preview.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </NativeSelect>
                </label>
              ))}
              <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                Date format
                <NativeSelect value={preview.dateOrder} disabled={pending}
                  onChange={(e) => file && runPreview(file, { mapping: preview.mapping, dateOrder: e.target.value as DateOrder })}>
                  <option value="dmy">Day / month / year</option>
                  <option value="mdy">Month / day / year</option>
                  <option value="ymd">Year-month-day</option>
                </NativeSelect>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                Paid with (all rows)
                <NativeSelect value={pm} onChange={(e) => setPm(e.target.value)}>
                  <option value="">Not specified</option>
                  {paymentMethods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </NativeSelect>
              </label>
            </CardContent>
          </Card>

          {!preview.mappingComplete ? (
            <p className="text-[13px] text-warning">Choose at least a date, a description and an amount (or debit/credit) column.</p>
          ) : (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
                {TABS.map((t) => {
                  const count = preview.rows.filter((r) => t.match(r, !!choices.get(r.index)?.selected)).length;
                  return (
                    <Button key={t.key} size="sm" variant={tab === t.key ? "secondary" : "ghost"} onClick={() => { setTab(t.key); setLimit(PAGE); }}>
                      {t.label} <span className="tabular text-muted-foreground">{count}</span>
                    </Button>
                  );
                })}
                <span className="ml-auto text-xs text-muted-foreground">
                  {Object.entries(preview.summary.byStatus).filter(([, n]) => n > 0).map(([s, n]) => `${n} ${STATUS[s as RowStatus].label.toLowerCase()}`).join(" · ")}
                </span>
              </div>
              {visible.length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px] text-muted-foreground">No rows here.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-[13px]">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="w-10 px-4 py-2 sm:px-5"><span className="sr-only">Import</span></th>
                        <th className="px-2 py-2 font-medium">Date</th>
                        <th className="px-2 py-2 font-medium">Description</th>
                        <th className="px-2 py-2 font-medium">Status</th>
                        <th className="px-2 py-2 text-right font-medium">Amount</th>
                        <th className="w-32 px-4 py-2 font-medium sm:pr-5">Import as</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {visible.slice(0, limit).map((r) => {
                        const c = choices.get(r.index)!;
                        const s = STATUS[r.status];
                        return (
                          <tr key={r.index} className={cn(!c.selected && "text-muted-foreground")}>
                            <td className="px-4 py-2 sm:px-5">
                              <Checkbox checked={c.selected} disabled={r.status === "imported"} aria-label={`Import ${r.description}`}
                                onChange={(e) => setChoice(r.index, { selected: e.target.checked })} />
                            </td>
                            <td className="whitespace-nowrap px-2 py-2 tabular">{dateFmt.format(new Date(`${r.date}T00:00:00Z`))}{r.time && <span className="text-subtle-foreground"> {r.time}</span>}</td>
                            <td className="max-w-[320px] px-2 py-2">
                              <p className="truncate" title={r.description}>{r.description}</p>
                              <p className="truncate text-xs text-subtle-foreground">
                                {r.merchantName ?? "No merchant detected"}
                                {r.duplicateOf && ` · matches “${r.duplicateOf.description}”`}
                              </p>
                            </td>
                            <td className="px-2 py-2"><Badge variant={s.variant} title={s.help}>{s.label}</Badge></td>
                            <td className={cn("whitespace-nowrap px-2 py-2 text-right tabular", r.direction === "credit" && c.selected && "text-success")}>
                              {r.direction === "credit" ? "+" : ""}{formatMoney(r.amountPaise, currency)}
                            </td>
                            <td className="px-4 py-2 sm:pr-5">
                              {r.direction === "debit" ? <span className="text-xs">Expense</span> : (
                                <NativeSelect aria-label="Import as" value={c.kind} className="h-7 text-xs" disabled={r.status === "imported"}
                                  onChange={(e) => setChoice(r.index, { kind: e.target.value as ImportKind })}>
                                  <option value="refund">Refund</option>
                                  <option value="reversal">Reversal</option>
                                </NativeSelect>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {visible.length > limit && (
                    <div className="border-t border-border px-5 py-3 text-center">
                      <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, visible.length - limit)} more of {visible.length - limit}</Button>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {preview.errorCount > 0 && (
            <details className="rounded-xl border border-border bg-card px-5 py-3 text-[13px]">
              <summary className="cursor-pointer text-warning">{preview.errorCount} row{preview.errorCount === 1 ? "" : "s"} couldn’t be read and will be skipped</summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {preview.errors.map((e) => (
                  <li key={`${e.index}-${e.message}`}><span className="tabular">Row {e.index + 1}:</span> {e.message}{e.raw.length > 0 && <span className="text-subtle-foreground"> — {e.raw.filter(Boolean).slice(0, 4).join(", ").slice(0, 120)}</span>}</li>
                ))}
              </ul>
            </details>
          )}

          <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px]">
              <span className="font-medium">{selected.n} selected</span>
              <span className="text-muted-foreground"> · spend {formatMoney(selected.spend, currency)}{selected.refunds > 0 && ` · refunds ${formatMoney(selected.refunds, currency)}`} · times in {timezone}</span>
            </p>
            <Button onClick={commit} disabled={pending || selected.n === 0 || !preview.mappingComplete}>
              {pending && <Loader2 className="animate-spin" />} Import {selected.n} transaction{selected.n === 1 ? "" : "s"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
