export const REPORT_MONTHS = ["Leden", "Únor", "Březen", "Duben", "Květen", "Červen", "Červenec", "Srpen", "Září", "Říjen", "Listopad", "Prosinec"];

export function defaultReportPeriod(project, today = new Date()) {
  const start = new Date(project.startDate);
  const end = new Date(project.endDate);
  const selected = today < start ? start : today > end ? end : today;
  return { month: selected.getMonth() + 1, year: selected.getFullYear() };
}

export function projectReportYears(project) {
  const firstYear = new Date(project.startDate).getFullYear();
  const lastYear = new Date(project.endDate).getFullYear();
  return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);
}

export const reportPeriodLabel = ({ month, year }) => `${REPORT_MONTHS[month - 1].toLocaleLowerCase("cs")} ${year}`;

export function reportPeriodForRange(current, { dateFrom, dateTo }) {
  const currentMonth = `${current.year}-${String(current.month).padStart(2, "0")}`;
  if (!dateFrom || !dateTo || (currentMonth >= dateFrom.slice(0, 7) && currentMonth <= dateTo.slice(0, 7))) return current;
  const [year, month] = dateTo.split("-").map(Number);
  return { month, year };
}
