'use client'

import { useEffect, useState } from 'react'
import { searchSalesParties } from './sales-actions'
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
  const [results, setResults] = useState<SelectedParty[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {

    if (!open || disabled) return

    let cancelled = false

    setLoading(true)
    setResults([])
    setError('')

    const timer = window.setTimeout(async () => {

      try {

        const result = await searchSalesParties(value, 0)

        if (cancelled) return

        if (result.ok) {
          setResults(result.parties)
        } else {
          setError(result.message)
        }

      } catch {

        if (!cancelled)
          setError('Unable to search parties.')

      } finally {

        if (!cancelled)
          setLoading(false)

      }

    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }

  }, [value, open, disabled])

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
            setResults([])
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
