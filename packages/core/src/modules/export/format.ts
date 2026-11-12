export type File = { name: string; text: string };
export type Cell = string | number;

/** Stored numbers use their ordinary string representation, without rounding. */
export function cell(value: Cell): string {
  const text = String(value);
  return /[",\r\n]|^#/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}
export function comments(text: string): string {
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').map(line => '# ' + line).join('\n');
}
export function csv(header: string, rows: Cell[][], notice: string, notes: string[] = []): string {
  const metadata = [notice, ...notes].join('; ');
  // Whole-design notes occur once, including for empty schedules; each real row carries the notice.
  return [header + ',' + cell('notice: ' + metadata), ...rows.map(row => [...row, notice].map(cell).join(','))].join('\n') + '\n';
}

/** Read CSV records, including quoted newlines and doubled quotes; skip only actual comment records. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, atStart = true;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (atStart && char === '#') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    atStart = false;
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === ',' || char === '\n')) {
      row.push(field); field = '';
      if (char === '\n') { rows.push(row); row = []; atStart = true; }
    } else field += char;
  }
  if (quoted) throw new Error('export: unterminated CSV field');
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/** toFixed uses exponents above 1e21; expand those too so derived coordinates remain decimal. */
export function fixed(value: number, digits = 6): string {
  if (!Number.isFinite(value)) throw new Error('export: derived value must be finite');
  const text = value.toFixed(digits);
  if (!/[eE]/.test(text)) return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text;
  const [mantissa, exponent] = text.toLowerCase().split('e');
  const sign = mantissa!.startsWith('-') ? '-' : '';
  const parts = mantissa!.replace('-', '').split('.'), decimals = parts[1] ?? '';
  const whole = parts[0]! + decimals + '0'.repeat(Number(exponent) - decimals.length);
  return sign + whole + (digits ? '.' + '0'.repeat(digits) : '');
}

export function xml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
