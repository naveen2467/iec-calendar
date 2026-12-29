export function getRequiredMonthlyPlanDates(year, monthIndex, holidays = []) {
  const holidayDates = new Set(holidays.map((holiday) => holiday.holiday_date));
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const dates = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, monthIndex, day);
    const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (date.getDay() !== 0 && !holidayDates.has(dateKey)) dates.push(dateKey);
  }

  return dates;
}

export function getExcludedMonthlyPlanDates(year, monthIndex, holidays = []) {
  const requiredDates = new Set(getRequiredMonthlyPlanDates(year, monthIndex, holidays));
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const excludedDates = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!requiredDates.has(dateKey)) excludedDates.push(dateKey);
  }

  return excludedDates;
}
