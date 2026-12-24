'use client'

import { useState } from 'react'
import { searchSalesParties } from './sales-actions'

type Party = {
  id: string
  name: string
}

export default function SalesPostingControls({
  disabled,
  customerName,
  initialParty,
  onIssue,
}: {
  disabled: boolean
  customerName: string
  initialParty: Party | null
  onIssue: (partyId: string) => Promise<void>
}) {

  const [query, setQuery] = useState(initialParty?.name ?? customerName)
  const [searchedQuery, setSearchedQuery] = useState('')
  const [parties, setParties] = useState<Party[]>([])
  const [selected, setSelected] = useState<Party | null>(initialParty)
  const [offset, setOffset] = useState(0)
  const [searched, setSearched] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function search(nextOffset: number, term: string) {

    setBusy(true)
    setMessage('')

    try {
      const result = await searchSalesParties(term, nextOffset)

      if (result.ok) {
        setParties(result.parties)
        setOffset(nextOffset)
        setSearchedQuery(term)
        setSearched(true)
      } else {
        setMessage(result.message)
      }
    } catch {
      setMessage('Party search failed. Please retry.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="si-posting">

      <h2>Issue Official Invoice</h2>

      {disabled && (
        <p>Save all invoice changes before posting.</p>
      )}

      <fieldset disabled={disabled || busy}>

        <label>
          Customer / Party Account
          <div className="si-category-form">

            <input
              value={query}
              maxLength={200}
              placeholder="Search customer or travel agent"
              onChange={e => {
                setQuery(e.target.value)
                setSelected(null)
                setConfirmed(false)
              }}
            />

            <button type="button"
              onClick={() => search(0, query)}>
              Search
            </button>

          </div>
        </label>

        {searched && (
          <div className="si-party-results">

            {parties.map(party => (
              <button
                type="button"
                className="si-secondary"
                key={party.id}
                onClick={() => {
                  setSelected(party)
                  setConfirmed(false)
                }}
              >
                {party.name}
              </button>
            ))}

            {!parties.length && (
              <p>No matching party accounts.</p>
            )}

            <div className="si-buttons">

              {offset > 0 && (
                <button type="button"
                  onClick={() => search(
                    Math.max(0, offset - 50),
                    searchedQuery
                  )}>
                  Previous
                </button>
              )}

              {parties.length === 50 && (
                <button type="button"
                  onClick={() => search(
                    offset + 50,
                    searchedQuery
                  )}>
                  Next
                </button>
              )}

            </div>

          </div>
        )}

        {message && <p role="status">{message}</p>}

        {selected && (
          <div className="si-selected-party">
            <p>Billing party: <strong>{customerName}</strong></p>
            <p>Ledger account: <strong>{selected.name}</strong></p>
          </div>
        )}

        <p>
          This posts a new PKR credit sale.
          Payments are recorded separately.
        </p>

        <label className="si-post-confirm">

          <input
            type="checkbox"
            checked={confirmed}
            onChange={e => setConfirmed(e.target.checked)}
          />

          <span>
            I confirm this is earned revenue from a new sale,
            not a previously recorded booking or advance.
            The full amount is revenue earned by AIMA, with
            no supplier pass-through or separate tax amount.
            The selected party account is correct.
          </span>

        </label>

        <div className="si-buttons">

          <button
            type="button"
            disabled={disabled || busy || !selected || !confirmed}
            onClick={async () => {

              if (!selected || !confirmed || disabled) return

              if (!window.confirm(
                'Issue this official invoice and post it to the General Ledger?'
              )) return

              setBusy(true)

              try {
                await onIssue(selected.id)
              } finally {
                setBusy(false)
              }

            }}
          >
            Post Invoice
          </button>

        </div>

      </fieldset>

    </section>
  )
}
