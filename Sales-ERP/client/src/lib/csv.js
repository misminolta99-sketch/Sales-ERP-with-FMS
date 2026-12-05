// Download a table as a CSV file that opens correctly in Excel (incl. ₹ and Indian text).
//
//   downloadCsv('lost-enquiries.csv', rows, [
//     ['No.', (r) => r.code],
//     ['Party', (r) => r.party],
//   ]);
export function downloadCsv(filename, rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map(([h]) => esc(h)).join(',')];
  for (const r of rows) lines.push(columns.map(([, get]) => esc(get(r))).join(','));
  // The "byte order mark" (\uFEFF) tells Excel the file is UTF-8, so special characters show correctly.
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
