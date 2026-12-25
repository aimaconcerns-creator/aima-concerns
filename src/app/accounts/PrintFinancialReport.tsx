'use client'

export default function PrintFinancialReport({ landscape }: { landscape: boolean }) {
  return <>
    <style>{`
      .aima17p .report-brand {display:none}
      @media print {
        @page {size:A4 ${landscape?'landscape':'portrait'};margin:14mm}
        body *:has(.aima17p),body,html,.aima17p {
          display:block!important;position:static!important;overflow:visible!important;
          margin:0!important;padding:0!important;height:auto!important;min-height:0!important;
          max-height:none!important;width:auto!important;max-width:none!important;
          transform:none!important;background:white!important;border:none!important;box-shadow:none!important
        }
        body *:not(:has(.aima17p)):not(.aima17p):not(.aima17p *),
        .aima17p form,.aima17p button {display:none!important}
        .aima17p .report-brand {display:block!important;font-size:12pt;font-weight:700;letter-spacing:2px;border-bottom:2px solid #143c44;padding-bottom:8pt;margin-bottom:10pt}
        .aima17p,.aima17p * {color:#111!important;background:white!important;box-shadow:none!important}
        .aima17p div {overflow:visible!important}
        .aima17p table {width:100%!important;min-width:0!important;font:9pt Arial,sans-serif!important}
        .aima17p :is(th,td) {padding:5pt 3pt!important;white-space:normal!important;overflow-wrap:anywhere;border-bottom:1px solid #ccc!important}
        .aima17p thead {display:table-header-group}
        .aima17p tfoot {display:table-row-group}
        .aima17p tr {break-inside:avoid}
        .aima17p tr:has(.group),.aima17p h2,.aima17p .report-brand {break-after:avoid}
        .aima17p .sum {break-before:avoid}
        .aima17p .sum>*,.aima17p .group,.aima17p thead th {font-weight:bold!important;border-top:1px solid #555}
        .aima17p p {font-size:9pt}
      }
    `}</style>
    <button type="button" style={{float:'right'}} onClick={()=>window.print()}>Print report</button>
    <div className="report-brand">AIMA CONCERNS · ACCOUNTS &amp; FINANCE</div>
  </>
}
