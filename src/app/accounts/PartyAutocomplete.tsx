'use client'

import { useEffect, useState } from 'react'
import { filterParties,lookupParties } from './quick-parties'
import './party-autocomplete.css'

export type SelectedParty = {
  id: string
  name: string
}

export default function PartyAutocomplete({
  value,
  selected,
  onChange,
  onSelect,
  disabled = false,
}: {
  value: string
  selected: SelectedParty | null
  onChange: (value: string) => void
  onSelect: (party: SelectedParty) => void
  disabled?: boolean
}) {

  const [open, setOpen] = useState(false)
  const [directory,setDirectory]=useState<SelectedParty[]|null>(null)
  const [remote,setRemote]=useState<{query:string;rows:SelectedParty[]}|null>(null)
  const [error,setError]=useState('')
  const visible=open&&!disabled
  useEffect(()=>{
    setDirectory(null)
    setRemote(null)
    setError('')
    if(!visible)return
    const controller=new AbortController()
    lookupParties('',controller.signal).then(rows=>{
      if(!controller.signal.aborted)setDirectory(rows)
    }).catch(()=>{
      if(!controller.signal.aborted)setError('Unable to load parties. Close and reopen to retry.')
    })
    return ()=>controller.abort()
  },[visible])

  // A full page may omit matches. Ask the database when the directory reaches its limit.
  const search=directory?.length===50?value.trim():''
  useEffect(()=>{
    if(!visible||!directory)return
    setRemote(null)
    setError('')
    if(!search)return
    const controller=new AbortController()
    const timer=window.setTimeout(()=>{
      lookupParties(search,controller.signal).then(rows=>{
        if(!controller.signal.aborted)setRemote({query:search,rows})
      }).catch(()=>{
        if(!controller.signal.aborted)setError('Unable to search parties.')
      })
    },120)
    return ()=>{window.clearTimeout(timer);controller.abort()}
  },[visible,directory,search])
  const results=search?(remote?.query===search?remote.rows:[]):filterParties(directory||[],value)
  const loading=!error&&(!directory||Boolean(search&&remote?.query!==search))

  return (
    <div className="party-autocomplete">

      <div className="party-autocomplete-input">

        <input
          aria-label="Search existing party accounts"
          aria-expanded={open && !disabled}
          autoComplete="off"
          placeholder="Type or select existing party..."
          maxLength={200}
          value={value}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={e => {
            onChange(e.target.value)
            setOpen(true)
          }}
          onKeyDown={e => {
            if (e.key === 'Escape')
              setOpen(false)
          }}
        />

        <button
          type="button"
          aria-label="Show party accounts"
          disabled={disabled}
          onClick={() => setOpen(old => !old)}
        >
          ▾
        </button>

      </div>

      {open && !disabled && (

        <div className="party-autocomplete-results">

          {loading ? (

            <p>Searching parties...</p>

          ) : error ? (

            <p role="alert">{error}</p>

          ) : results.length ? (

            <>

              {results.map(party => (

                <button
                  type="button"
                  key={party.id}
                  onClick={() => {
                    onSelect(party)
                    setOpen(false)
                  }}
                >
                  {party.name}
                  {selected?.id === party.id ? ' ✓' : ''}
                </button>

              ))}

              {results.length === 50 && (
                <p>Type more letters to refine results.</p>
              )}

            </>

          ) : (

            <p>No matching parties. Add one in Party Management.</p>

          )}

        </div>

      )}

      {selected && (

        <small className="party-autocomplete-selected">

          ✓ Linked to {selected.name}

        </small>

      )}

    </div>
  )
}
