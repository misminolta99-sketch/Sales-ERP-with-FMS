// Sends a table as a CSV or Excel (.xlsx) download.
//
//   sendTable(res, 'csv', 'transactions', [
//     { header: 'Invoice No', key: 'invoiceNo', width: 14 },
//     { header: 'Qty', key: 'qty', width: 10, numFmt: '#,##0.00' },
//   ], rows);
import ExcelJS from 'exceljs';

const csvCell = (v) => {
  if (v == null) return '';
  const s = String(v);
  // Cells starting with = + - @ could run as formulas in Excel — prefix them with '.
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function sendTable(res, format, baseName, columns, rows, { title } = {}) {
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `${baseName}-${stamp}`;

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Minolta Chem ERP';
    const ws = wb.addWorksheet(title || baseName, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? 14,
      style: c.numFmt ? { numFmt: c.numFmt } : {},
    }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    for (const r of rows)
      ws.addRow(Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? null])));
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }

  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c.key])).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n')); // BOM so Excel shows ₹ and Indian text correctly
}
