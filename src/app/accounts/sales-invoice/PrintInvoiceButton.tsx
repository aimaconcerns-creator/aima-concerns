'use client'

import {useEffect} from 'react'

export default function PrintInvoiceButton() {
  useEffect(()=>{
    if(window.location.hash!=='#print')return
    let active=true
    void document.fonts.ready.then(()=>{
      if(!active||window.location.hash!=='#print')return
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search)
      window.print()
    })
    return ()=>{active=false}
  },[])
  return (
    <button type="button" onClick={() => window.print()}>
      Print / Save as PDF
    </button>
  )
}
