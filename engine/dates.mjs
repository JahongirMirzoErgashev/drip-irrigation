const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Parse and validate a YYYY-MM-DD date string in UTC.
 * @param {string} d
 * @returns {{ year: number, month: number, day: number, utcMs: number }}
 */
function parseDate(d) {
  if (typeof d !== 'string') {
    throw new RangeError('Invalid date: expected YYYY-MM-DD string');
  }
  const m = DATE_RE.exec(d);
  if (!m) {
    throw new RangeError(`Malformed date: ${d}`);
  }
  const year = Number(m[1]);
  const mon = Number(m[2]);
  const day = Number(m[3]);
  if (mon < 1 || mon > 12 || day < 1 || day > 31) {
    throw new RangeError(`Invalid calendar date: ${d}`);
  }
  const dt = new Date(0);
  dt.setUTCFullYear(year, mon - 1, day);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== mon - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${d}`);
  }
  return { year, month: mon, day, utcMs: dt.getTime() };
}

/**
 * Format a UTC timestamp (ms at midnight) as YYYY-MM-DD.
 * @param {number} utcMs
 * @returns {string}
 */
function formatUtcDate(utcMs) {
  const dt = new Date(utcMs);
  const year = dt.getUTCFullYear();
  if (!Number.isFinite(year) || year < 0 || year > 9999) {
    throw new RangeError('Resulting date year out of YYYY-MM-DD range');
  }
  const y = String(year).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Add integer days n to date d (YYYY-MM-DD) in UTC.
 * @param {string} d
 * @param {number} n
 * @returns {string}
 */
export function addDays(d, n) {
  const { utcMs } = parseDate(d);
  if (typeof n !== 'number' || !Number.isInteger(n)) {
    throw new RangeError('Day offset must be a finite integer');
  }
  return formatUtcDate(utcMs + n * MS_PER_DAY);
}

/**
 * Signed difference in days (b - a) in UTC.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function diffDays(a, b) {
  const pa = parseDate(a);
  const pb = parseDate(b);
  return Math.round((pb.utcMs - pa.utcMs) / MS_PER_DAY);
}

/**
 * Calendar month (1-12) for date d.
 * @param {string} d
 * @returns {number}
 */
export function month(d) {
  return parseDate(d).month;
}

/**
 * Day of week (0 = Sunday .. 6 = Saturday) in UTC for date d.
 * @param {string} d
 * @returns {number}
 */
export function weekday(d) {
  const { utcMs } = parseDate(d);
  return new Date(utcMs).getUTCDay();
}
