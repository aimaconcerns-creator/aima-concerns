'use client'
export default function Print(){
  return <button type="button" onClick={()=>window.print()}>Print / Save PDF</button>
}
