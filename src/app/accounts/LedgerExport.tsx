'use client'

export default function LedgerExport({
  filename,
  rows,
}: {
  filename: string
  rows: string[][]
}) {
  function download() {

    const csv = rows.map(row =>
      row.map(value => {
        let cell = String(value ?? '')

        // Prevent spreadsheet formula injection.
        if (
          /^[\s]*[=+\-@\t\r\n]/.test(cell) &&
          !/^-?\d+(\.\d+)?$/.test(cell)
        ) {
          cell = "'" + cell
        }

        return '"' + cell.replace(/"/g, '""') + '"'
      }).join(',')
    ).join('\r\n')

    const blob = new Blob(
      ['\uFEFF' + csv],
      { type: 'text/csv;charset=utf-8;' }
    )

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = filename

    document.body.appendChild(link)
    link.click()
    link.remove()

    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="gl-tools gl-no-print">
      <button type="button" onClick={download}>
        Export CSV
      </button>

      <button type="button" onClick={() => window.print()}>
        Print report
      </button>
    </div>
  )
}
