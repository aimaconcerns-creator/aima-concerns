'use client'

import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'

import {
  savePartyProfile,
  type PartyProfile,
} from './party-profile-actions'

import './party-profile.css'

const categories=[
  'Unclassified',
  'Customer',
  'Supplier',
  'Airline',
  'Travel Agent',
  'Customer & Supplier',
  'Other',
]

function blank():PartyProfile {

  return {
    id:'',
    version:0,
    party_code:'',
    name:'',
    category:'Customer',
    contact_person:'',
    phone:'',
    email:'',
    address:'',
    tax_number:'',
    note:'',
    payment_terms:0,
    credit_limit:'0.00',
  }
}

export default function PartyProfileEditor({
  selected,
}:{
  selected:PartyProfile|null
}) {

  const router=useRouter()

  const [open,setOpen]=useState(false)

  const [profile,setProfile]=useState<PartyProfile>(
    selected??blank()
  )

  const [busy,setBusy]=useState(false)

  const [notice,setNotice]=useState('')

  const lock=useRef(false)

  function change<K extends keyof PartyProfile>(
    key:K,value:PartyProfile[K]
  ) {

    setProfile(old=>({...old,[key]:value}))
  }

  function create() {

    setProfile({
      ...blank(),
      id:crypto.randomUUID(),
    })

    setNotice('')
    setOpen(true)
  }

  function edit() {

    if(!selected) return

    setProfile({...selected})
    setNotice('')
    setOpen(true)
  }

  async function save() {

    if(lock.current) return

    if(profile.name.trim().length<2) {

      setNotice('Enter the party name.')
      return
    }

    if(!/^\d{1,16}(\.\d{1,2})?$/.test(
      profile.credit_limit
    )) {

      setNotice('Enter a valid credit limit.')
      return
    }

    lock.current=true
    setBusy(true)

    try {

      const result=await savePartyProfile(profile)

      if(result.ok) {

        setProfile(result.profile)

        setNotice(
          'Party '+result.profile.party_code+
          ' saved successfully.'
        )

        setOpen(false)

        router.push(
          '/accounts?'+new URLSearchParams({
            section:'parties',
            party:result.profile.id,
            q:result.profile.name,
          }).toString()
        )

        router.refresh()

      } else {

        setNotice(result.message)

      }

    } catch {

      setNotice(
        'Save result uncertain. Search for the party before trying again.'
      )

    } finally {

      lock.current=false
      setBusy(false)

    }
  }

  return (
    <section className="fin-card no-party-print party-profile">

      <div className="party-profile-heading">

        <div>

          <h2>Manage Party Accounts</h2>

          <p>Create or update customers and suppliers.</p>

        </div>

        <div className="party-profile-buttons">

          <button
            type="button"
            disabled={busy}
            onClick={create}>
            + Add Party
          </button>

          {selected&&(

            <button
              type="button"
              disabled={busy}
              className="party-profile-secondary"
              onClick={edit}>
              Edit Party
            </button>

          )}

        </div>

      </div>

      {selected&&!open&&(

        <div className="party-profile-info">

          <strong>{selected.name}</strong>

          <span>
            {selected.party_code}
            {' · '}
            {selected.category}
          </span>

          {selected.phone&&(
            <span>{selected.phone}</span>
          )}

        </div>

      )}

      {notice&&(
        <p role="status"
          className="party-profile-notice">
          {notice}
        </p>
      )}

      {open&&(

        <form onSubmit={e=>{
          e.preventDefault()
          void save()
        }}>

          <fieldset disabled={busy}>

            <h3>
              {profile.version===0
                ?'New Party Account'
                :'Edit Party Account'}
            </h3>

            <div className="party-profile-grid">

              <label>

                Party Code

                <input
                  value={profile.party_code||
                    'Automatically generated'}
                  readOnly/>

              </label>

              <label>

                Party Name *

                <input
                  required
                  minLength={2}
                  maxLength={200}
                  value={profile.name}
                  onChange={e=>change(
                    'name',e.target.value
                  )}/>

              </label>

              <label>

                Party Category *

                <select
                  value={profile.category}
                  onChange={e=>change(
                    'category',e.target.value
                  )}>

                  {categories.map(c=>(
                    <option key={c}>{c}</option>
                  ))}

                </select>

              </label>

              <label>

                Contact Person

                <input
                  maxLength={150}
                  value={profile.contact_person}
                  onChange={e=>change(
                    'contact_person',e.target.value
                  )}/>

              </label>

              <label>

                Mobile / Phone

                <input
                  type="tel"
                  maxLength={50}
                  value={profile.phone}
                  onChange={e=>change(
                    'phone',e.target.value
                  )}/>

              </label>

              <label>

                Email Address

                <input
                  type="email"
                  maxLength={200}
                  value={profile.email}
                  onChange={e=>change(
                    'email',e.target.value
                  )}/>

              </label>

              <label>

                NTN / Tax Number

                <input
                  maxLength={100}
                  value={profile.tax_number}
                  onChange={e=>change(
                    'tax_number',e.target.value
                  )}/>

              </label>

              <label>

                Payment Terms (Days)

                <input
                  type="number"
                  min={0}
                  max={365}
                  step={1}
                  value={profile.payment_terms}
                  onChange={e=>change(
                    'payment_terms',
                    Number(e.target.value)
                  )}/>

              </label>

              <label>

                Credit Limit (PKR)

                <input
                  inputMode="decimal"
                  value={profile.credit_limit}
                  onChange={e=>change(
                    'credit_limit',e.target.value
                  )}/>

                <small>
                  Reference only. Automatic enforcement
                  is not yet enabled.
                </small>

              </label>

              <label>

                Address

                <textarea
                  rows={3}
                  maxLength={1000}
                  value={profile.address}
                  onChange={e=>change(
                    'address',e.target.value
                  )}/>

              </label>

              <label>

                Notes / Remarks

                <textarea
                  rows={3}
                  maxLength={1000}
                  value={profile.note}
                  onChange={e=>change(
                    'note',e.target.value
                  )}/>

              </label>

            </div>

            <p className="party-profile-notice">
              This creates or updates the party profile only.
              It does not create an opening balance or
              modify existing financial transactions.
            </p>

            <div className="party-profile-buttons">

              <button type="submit">

                {busy?'Saving...':
                  profile.version===0
                    ?'Create Party'
                    :'Save Changes'}

              </button>

              <button
                type="button"
                className="party-profile-secondary"
                onClick={()=>setOpen(false)}>

                Cancel

              </button>

            </div>

          </fieldset>

        </form>

      )}

    </section>
  )
}
