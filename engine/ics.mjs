import { diffDays } from './dates.mjs';
import { hoursText } from './hydraulics.mjs';

const TIME_RE = /^(\d{2}):(\d{2})$/;
const TASHKENT_OFFSET_MS = 5 * 3600 * 1000;
const UTF8_ENCODER = new TextEncoder();

function formatUtcStamp(ms) {
  const dt = new Date(ms);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function escapeText(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldLine(line) {
  if (UTF8_ENCODER.encode(line).length <= 75) {
    return line;
  }
  const chunks = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = UTF8_ENCODER.encode(ch).length;
    if (curBytes + b > 75) {
      chunks.push(cur);
      cur = ` ${ch}`;
      curBytes = 1 + b;
    } else {
      cur += ch;
      curBytes += b;
    }
  }
  if (cur.length > 0) {
    chunks.push(cur);
  }
  return chunks.join('\r\n');
}

/**
 * Build an RFC 5545 iCalendar string for scheduled irrigations.
 * Local `time` is Tashkent (UTC+5) and converted to UTC (`Z`) in output.
 * @param {{ fieldId: string|number, fieldName: string, items: Array<{ date: string, hours: number|null, m3: number }>, time?: string, now: string }} params
 * @returns {string}
 */
export function buildIcs(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing buildIcs parameters');
  }
  const { fieldId, fieldName, items, time = '06:00', now } = params;

  if (
    fieldId === null ||
    fieldId === undefined ||
    (typeof fieldId !== 'string' && typeof fieldId !== 'number') ||
    String(fieldId).length === 0
  ) {
    throw new RangeError('fieldId is required');
  }
  if (typeof fieldName !== 'string') {
    throw new RangeError('fieldName must be a string');
  }
  if (!Array.isArray(items)) {
    throw new RangeError('items must be an array');
  }
  if (typeof time !== 'string') {
    throw new RangeError('time must be HH:MM string');
  }
  const tm = TIME_RE.exec(time);
  if (!tm) {
    throw new RangeError(`Malformed time: ${time}`);
  }
  const hh = Number(tm[1]);
  const mm = Number(tm[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    throw new RangeError(`Invalid time: ${time}`);
  }
  if (typeof now !== 'string') {
    throw new RangeError('now ISO string is required');
  }
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) {
    throw new RangeError(`Malformed now timestamp: ${now}`);
  }

  const dtstamp = formatUtcStamp(nowMs);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tomchi//Irrigation Schedule//UZ',
    'CALSCALE:GREGORIAN',
  ];

  let previousEnd = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      throw new RangeError('Invalid item in items');
    }
    diffDays(item.date, item.date);
    if (typeof item.m3 !== 'number' || !Number.isFinite(item.m3) || item.m3 < 0) {
      throw new RangeError('Item m3 must be >= 0');
    }
    if (item.hours !== null && item.hours !== undefined) {
      if (typeof item.hours !== 'number' || !Number.isFinite(item.hours) || item.hours < 0) {
        throw new RangeError('Item hours must be >= 0');
      }
    }

    const [y, mo, d] = item.date.split('-').map(Number);
    const clock = item.time && TIME_RE.exec(item.time);
    const startMs = Date.UTC(y, mo - 1, d, clock ? +clock[1] : hh, clock ? +clock[2] : mm, 0) - TASHKENT_OFFSET_MS;
    const duration = item.hours > 0 ? (item.hours < 5/60 ? Math.max(1, Math.round(item.hours*3600)) : Math.round(item.hours*60)*60) : 0;
    const endMs = startMs + duration * 1000;
    if (params.futureOnly) {
      if (startMs <= nowMs) throw new RangeError('past');
      if (startMs < previousEnd) throw new RangeError('overlap');
      const cutoff = Date.parse(params.cutoff + 'T00:00:00+05:00');
      if (startMs >= cutoff || endMs > cutoff) throw new RangeError('cutoff');
      previousEnd = endMs;
    }
    const m3Rounded = Number(item.m3.toFixed(4));
    const durDesc =
      item.hours !== null && item.hours !== undefined ? hoursText(item.hours) : 'vaqt noma\u2018lum';
    const summary = `Sug\u2018orish: ${fieldName} (${m3Rounded} m\u00B3)`;
    const description = `${fieldName}: ${m3Rounded} m\u00B3 (${durDesc})`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:tomchi-${fieldId}-${item.date}@tomchi`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${formatUtcStamp(startMs)}`,
      ...(duration ? [`DTEND:${formatUtcStamp(endMs)}`] : []),
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(description)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:PT0S',
      `DESCRIPTION:${escapeText(summary)}`,
      'END:VALARM',
      ...(!params.futureOnly || startMs - 12 * 3600000 > nowMs ? [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT12H',
      `DESCRIPTION:${escapeText(summary)}`,
      'END:VALARM'] : []),
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
