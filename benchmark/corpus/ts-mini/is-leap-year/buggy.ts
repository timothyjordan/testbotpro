/** Determine whether a Gregorian year is a leap year. */
export function isLeapYear(year: number): boolean {
  // BUG: the century rule is ignored — 1900 and 2100 are wrongly leap years.
  return year % 4 === 0;
}
