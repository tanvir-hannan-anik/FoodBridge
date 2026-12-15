import type { Metadata } from "next";
import Link from "next/link";
import { MonthlyMealsChart, ShareDoughnut } from "@/components/charts/report-charts";
import { PageHeader } from "@/components/layout/page-header";
import { BreakdownTable, monthLabel, ReportSummary } from "@/components/reports/report-view";
import { Card, CardBody, CardHeader, Input } from "@/components/ui";
import type { FoodCategory } from "@/db/schema";
import { requireRole } from "@/lib/auth/dal";
import { CATEGORY_LABEL } from "@/lib/donations/meta";
import { hasReportFilters, parseReportQuery } from "@/lib/reports/meta";
import { getReport } from "@/lib/reports/service";
import { getI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("Your report") };
}

/** The NGO's own report: food received and meals served, by month and category. */
export default async function NgoReportPage({ searchParams }: PageProps<"/ngo/reports">) {
  const ngo = await requireRole("ngo");
  const { fromRaw, toRaw, from, to } = parseReportQuery(await searchParams);
  const report = await getReport({ ngoId: ngo.id, from, to });
  const i18n = await getI18n();
  const { t } = i18n;

  return (
    <>
      <PageHeader eyebrow="NGO" title="Your report" description="Food delivered to your organisation and the meals you served. Useful for donors, funders and your own records." />

      <Card className="mb-6 overflow-hidden">
        <form method="get" action="/ngo/reports" className="grid grid-cols-2 gap-3 bg-cream-50 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-5">
          <Input label="From" name="from" type="date" defaultValue={fromRaw} />
          <Input label="To" name="to" type="date" defaultValue={toRaw} />
          <div className="col-span-2 flex gap-2 sm:col-span-1">
            <button type="submit" className="h-10 rounded-full bg-brand-950 px-5 text-sm font-semibold text-cream-50 hover:bg-brand-800">
              {t("Apply")}
            </button>
            {hasReportFilters({ from, to }) && (
              <Link href="/ngo/reports" className="grid h-10 place-items-center rounded-full border border-brand-900/15 px-4 text-sm font-semibold text-brand-900 hover:bg-cream-100">
                {t("Reset")}
              </Link>
            )}
          </div>
        </form>
      </Card>

      <ReportSummary row={report.summary} audience="ngo" />

      <div className="mt-6 grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader title="Meals over time" description="Chart.js · donated, distributed and expired meals by month posted." />
          <CardBody>
            <MonthlyMealsChart
              points={[...report.byMonth].reverse().map((r) => ({ label: monthLabel(r.key, i18n), postedMeals: r.postedMeals, mealsDelivered: r.mealsDelivered, expiredMeals: r.expiredMeals }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Meals by food category" />
          <CardBody>
            <ShareDoughnut label="Meals by food category" slices={report.byCategory.map((r) => ({ label: t(CATEGORY_LABEL[r.key as FoodCategory] ?? r.key), value: r.postedMeals }))} />
          </CardBody>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <BreakdownTable title="By month" description="When the donation was posted." first="Month" rows={report.byMonth} label={(k) => monthLabel(k, i18n)} audience="ngo" />
        <BreakdownTable title="By food category" first="Category" rows={report.byCategory} label={(k) => CATEGORY_LABEL[k as FoodCategory] ?? k} audience="ngo" />
      </div>
    </>
  );
}
