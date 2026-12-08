import type { FinanceData } from '@/pages/Finance'

/*
  Finance as Excel (te_0197): the whole company's claimed money for the dates chosen — the stages and expense types,
  each cost centre, and each person. Company colours: black heading, light grey header and total rows.
*/
export async function exportFinance(d: FinanceData, heading: string, stages: Array<[string, string]>) {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const thin = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } }
  const grid = { top: thin, left: thin, bottom: thin, right: thin }
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })
  const n = (v: unknown) => Math.round(Number(v ?? 0))

  const sheet = (name: string, head: string[], body: Array<Array<string | number>>, sumFrom: number | null) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }] })
    ws.addRow([heading]); ws.mergeCells(1, 1, 1, head.length)
    ws.addRow([name]); ws.mergeCells(2, 1, 2, head.length)
    ws.addRow(head)
    for (const r of body) ws.addRow(r)
    const total = sumFrom === null ? null : ws.addRow(head.map((_, i) => (i === 0 ? 'TOTAL' : i >= sumFrom ? body.reduce((t, r) => t + Number(r[i] ?? 0), 0) : null)))
    ws.eachRow((row, rn) => row.eachCell({ includeEmpty: true }, (cell, cn) => {
      if (cn > head.length) return
      cell.font = { name: 'Calibri', size: 10, bold: rn <= 3 || row === total }
      cell.alignment = { vertical: 'middle', wrapText: false }
      if (rn >= 3) cell.border = grid
      if (rn > 3 && typeof cell.value === 'number') cell.numFmt = '#,##0'
      if (rn === 1) { cell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = fill('FF111111') }
      if (rn === 3 || row === total) cell.fill = fill('FFF3F4F6')
    }))
    ws.getRow(1).height = 24
    ws.columns = head.map((h, i) => ({ width: Math.min(50, Math.max(h.length + 3, ...body.map(r => String(r[i] ?? '').length + 3))) }))
  }

  sheet('Summary', ['', 'Amount', 'Claims'], [
    ['Total claimed', n(d.total), d.claims],
    ['Km', Math.round(Number(d.km ?? 0)), ''],
    ['Extra km %', d.extra_pct ?? '', ''],
    ...stages.map(([k, l]) => [l, n(d.stages[k as keyof FinanceData['stages']].amount), d.stages[k as keyof FinanceData['stages']].claims] as Array<string | number>),
    ['', '', ''],
    ['Travel', n(d.kinds.travel), ''], ['DA', n(d.kinds.da), ''], ['Room stay', n(d.kinds.hotel), ''], ['Other', n(d.kinds.other), ''],
  ], null)
  sheet('Cost centres', ['Cost centre', 'People', 'Claims', 'Total'], d.centres.map(c => [c.cc, c.people, c.claims, n(c.total)]), 1)
  sheet('People', ['Name', 'E-code', 'Cost centre', 'Claims', 'Days', 'Km', 'Extra km %', 'Travel', 'DA', 'Room stay', 'Other', 'Total', 'With approvers', 'Approved', 'Paid'],
    d.list.map(p => [p.name, p.ecode, p.cc, p.claims, p.days, Math.round(Number(p.km ?? 0) * 10) / 10, p.extra_pct ?? '', n(p.travel), n(p.da), n(p.hotel), n(p.other), n(p.total), n(p.pending), n(p.approved), n(p.paid)]), 3)

  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `Travel finance ${heading.replace(/^Travel finance · /, '')}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
