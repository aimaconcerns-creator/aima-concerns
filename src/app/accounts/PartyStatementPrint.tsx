'use client'

export default function PartyStatementPrint() {

  return (
    <button
      type="button"
      className="no-party-print"
      onClick={()=>window.print()}
    >
      Print / Save Page as PDF
    </button>
  )
}
