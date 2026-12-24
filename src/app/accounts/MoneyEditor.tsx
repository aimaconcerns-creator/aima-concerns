'use client'

import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {createMoneyAccount,postMoneyTransfer} from './money-actions'
import './party-ledgers.css'
import './party-profile.css'

type Account={
  id:string
  name:string
  account_type:string
  bank_name:string|null
  account_reference:string|null
  is_active:boolean
  balance:string
}

type Transfer={
  id:string
  transfer_number:string
  transfer_date:string
  from_account:string
  to_account:string
  amount:string
  reference:string
}

function money(value:string){

  const [whole,decimal='']=String(value).split('.')

  return whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,','
  )+'.'+decimal.padEnd(2,'0')
}

export default function MoneyEditor({
  today,accounts,unallocated,transfers,
}:{
  today:string
  accounts:Account[]
  unallocated:{
    account_code:number
    transaction_count:number
    net_balance:string
  }[]
  transfers:Transfer[]
}){

  const router=useRouter()

  const [name,setName]=useState('')
  const [type,setType]=useState<'Bank'|'Cash'>('Bank')
  const [bank,setBank]=useState('')
  const [accountRef,setAccountRef]=useState('')

  const [from,setFrom]=useState('')
  const [to,setTo]=useState('')
  const [date,setDate]=useState(today)
  const [amount,setAmount]=useState('')
  const [reference,setReference]=useState('')

  const [busy,setBusy]=useState(false)
  const [uncertain,setUncertain]=useState(false)
  const [notice,setNotice]=useState('')

  const lock=useRef(false)
  const request=useRef('')

  const active=accounts.filter(a=>a.is_active)

  async function create(){

    if(lock.current||uncertain) return

    lock.current=true
    setBusy(true)

    try{

      const result=await createMoneyAccount({
        name,type,bank,reference:accountRef,
      })

      setNotice(result.ok
        ?'Account created successfully.'
        :result.message)

      if(result.ok){

        setName('')
        setBank('')
        setAccountRef('')
        router.refresh()

      }

    }catch{

      setNotice(
        'Creation result uncertain. Refresh and check the account list.'
      )

    }finally{

      lock.current=false
      setBusy(false)

    }
  }

  async function transfer(){

    if(lock.current||!from||!to||from===to)
      return

    if(!window.confirm(
      'Confirm that this actual money transfer has occurred.'
    )) return

    lock.current=true
    setBusy(true)

    request.current ||= crypto.randomUUID()

    try{

      const result=await postMoneyTransfer({
        id:request.current,
        from,to,date,amount,reference,
      })

      if(result.ok){

        setNotice(result.number+' posted successfully.')

        request.current=''
        setUncertain(false)
        setFrom('')
        setTo('')
        setAmount('')
        setReference('')
        router.refresh()

      }else{

        setNotice(result.message)
        setUncertain(result.uncertain)

        if(!result.uncertain)
          request.current=''

      }

    }catch{

      setUncertain(true)

      setNotice(
        'Transfer result uncertain. Retry the same transfer without changing its details.'
      )

    }finally{

      lock.current=false
      setBusy(false)

    }
  }

  return (
    <div className="party-workspace party-profile">

      {notice&&(
        <section className="fin-card" role="status">
          {notice}
        </section>
      )}

      <section className="fin-card">

        <h2>Bank & Cash Balances</h2>

        <p className="party-warning">
          These balances cover allocated ERP entries only.
          Opening balances and historical transactions
          have not yet been reconciled.
        </p>

        <div className="party-table">

          <table>
            <thead>
              <tr>
                <th>Account Name</th>
                <th>Type</th>
                <th>Bank</th>
                <th>Reference</th>
                <th>Allocated Balance (PKR)</th>
              </tr>
            </thead>

            <tbody>

              {accounts.map(a=>(
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.account_type}</td>
                  <td>{a.bank_name||'—'}</td>
                  <td>{a.account_reference||'—'}</td>
                  <td className="party-balance">
                    {money(a.balance)}
                  </td>
                </tr>
              ))}

              {!accounts.length&&(
                <tr>
                  <td colSpan={5}>
                    No accounts yet. Add an account below.
                  </td>
                </tr>
              )}

            </tbody>
          </table>

        </div>

        <h3>Unallocated General Ledger Balances</h3>

        {unallocated.map(a=>(
          <p key={a.account_code}>

            {a.account_code===1100?'Cash':'Bank'}:
            {' PKR '+money(a.net_balance)}
            {' · '+a.transaction_count+' journal lines'}

          </p>
        ))}

        {!unallocated.length&&(
          <p>No unallocated money entries.</p>
        )}

      </section>

      <section className="fin-card">

        <h2>Add Bank / Cash Account</h2>

        <form onSubmit={e=>{
          e.preventDefault()
          void create()
        }}>

          <fieldset disabled={busy||uncertain}>

            <div className="party-profile-grid">

              <label>

                Account Name

                <input required
                  minLength={2}
                  maxLength={150}
                  value={name}
                  onChange={e=>setName(e.target.value)}
                  placeholder="Main Office Cash"/>

              </label>

              <label>

                Account Type

                <select value={type}
                  onChange={e=>setType(
                    e.target.value==='Cash'?'Cash':'Bank'
                  )}>
                  <option>Bank</option>
                  <option>Cash</option>
                </select>

              </label>

              {type==='Bank'&&(
                <>

                  <label>

                    Bank Name

                    <input required
                      minLength={2}
                      maxLength={150}
                      value={bank}
                      onChange={e=>setBank(e.target.value)}/>

                  </label>

                  <label>

                    Account Reference / Last 4 Digits

                    <input maxLength={100}
                      value={accountRef}
                      onChange={e=>setAccountRef(e.target.value)}/>

                  </label>

                </>
              )}

            </div>

            <button type="submit">
              + Create Account
            </button>

          </fieldset>

        </form>

      </section>

      <section className="fin-card">

        <h2>Internal Money Transfer</h2>

        <p>Cash deposits, withdrawals and bank transfers.</p>

        <fieldset disabled={busy||uncertain}>

          <div className="party-profile-grid">

            <label>

              From Account

              <select value={from}
                onChange={e=>setFrom(e.target.value)}>

                <option value="">Select source</option>

                {active.map(a=>(
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}

              </select>

            </label>

            <label>

              To Account

              <select value={to}
                onChange={e=>setTo(e.target.value)}>

                <option value="">Select destination</option>

                {active.filter(a=>a.id!==from).map(a=>(
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}

              </select>

            </label>

            <label>

              Transfer Date

              <input type="date"
                max={today}
                value={date}
                onChange={e=>setDate(e.target.value)}/>

            </label>

            <label>

              Amount (PKR)

              <input inputMode="decimal"
                value={amount}
                onChange={e=>setAmount(e.target.value)}/>

            </label>

            <label>

              Transaction Reference

              <input maxLength={150}
                value={reference}
                onChange={e=>setReference(e.target.value)}/>

            </label>

          </div>

        </fieldset>

        <button
          disabled={
            busy||!from||!to||from===to||
            !date||date>today||
            !reference.trim()||
            !/^\d{1,16}(\.\d{1,2})?$/.test(amount)||
            Number(amount)<=0
          }
          onClick={transfer}>

          {busy?'Posting...':
            uncertain?'Retry Same Transfer':
            'Post Internal Transfer'}

        </button>

      </section>

      <section className="fin-card">

        <h2>Internal Transfer Register</h2>
        <p>Latest 50 transfers.</p>

        <div className="party-table">

          <table>

            <thead>
              <tr>
                <th>Transfer</th>
                <th>Date</th>
                <th>From</th>
                <th>To</th>
                <th>Reference</th>
                <th>Amount (PKR)</th>
              </tr>
            </thead>

            <tbody>

              {transfers.map(t=>(
                <tr key={t.id}>
                  <td>{t.transfer_number}</td>
                  <td>{t.transfer_date}</td>
                  <td>
                    {accounts.find(a=>a.id===t.from_account)
                      ?.name||'Unknown'}
                  </td>
                  <td>
                    {accounts.find(a=>a.id===t.to_account)
                      ?.name||'Unknown'}
                  </td>
                  <td>{t.reference}</td>
                  <td>{money(t.amount)}</td>
                </tr>
              ))}

              {!transfers.length&&(
                <tr>
                  <td colSpan={6}>No transfers recorded.</td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
