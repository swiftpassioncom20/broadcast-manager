import type { Settings } from './types';

const TZ = 'Asia/Bangkok';
type D = string | number | Date;
const parse = (d: D) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00+07:00') : new Date(d));
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone: TZ, ...o });

const FORMATS = {
  short: f({ day: 'numeric', month: 'short', year: 'numeric' }),
  long: f({ day: 'numeric', month: 'long', year: 'numeric' }),
  numeric: f({ day: '2-digit', month: '2-digit', year: 'numeric' }),
};
const DM = f({ day: 'numeric', month: 'short' }), TIME = f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const strip = (s: string) => s.replace(/\s*(พ\.ศ\.|ค\.ศ\.)\s*/g, ' ').trim();

export const fmtDate = (d: D | null | undefined, k: Settings['date_format'] = 'short') => (d ? strip(FORMATS[k].format(parse(d))) : '—');
export const fmtDayMonth = (d: D) => DM.format(parse(d));
export const fmtTime = (d: D | null | undefined) => (d ? TIME.format(parse(d)) : '—');
export const fmtWeekday = (d: D, w: 'long' | 'short' = 'long') => f({ weekday: w }).format(parse(d));
export const fmtMonth = (d: D) => strip(f({ month: 'long', year: 'numeric' }).format(parse(d)));
export const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('th-TH'));

const ISO = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
/** วันที่ตามเวลาไทย รูปแบบ YYYY-MM-DD */
export const bkkDate = (d: D = new Date()) => ISO.format(new Date(d));
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();
/** วันที่+เวลาไทย → ISO UTC */
export const bkkToUtc = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

export function elapsed(from: D, now: number) {
  const m = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60000));
  return m < 1 ? 'เพิ่งเริ่ม' : m < 60 ? `${m} นาที` : m < 1440 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${Math.floor(m / 1440)} วัน`;
}
export function ago(d: D, now = Date.now()) {
  const m = Math.floor((now - new Date(d).getTime()) / 60000);
  return m < 1 ? 'เมื่อสักครู่' : m < 60 ? `${m} นาทีก่อน` : m < 1440 ? `${Math.floor(m / 60)} ชม.ก่อน` : `${Math.floor(m / 1440)} วันก่อน`;
}
