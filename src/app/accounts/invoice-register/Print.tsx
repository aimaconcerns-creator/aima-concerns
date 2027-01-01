'use client'
export default function Print(){
  return <button type="button" className="ir-print" onClick={()=>window.print()}><svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM16 11h2"/></svg>Print / PDF</button>
}
