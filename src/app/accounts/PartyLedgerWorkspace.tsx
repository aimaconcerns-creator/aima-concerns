import Link from 'next/link'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import PartyStatementPrint from './PartyStatementPrint'
import PartyProfileEditor from './PartyProfileEditor'
import type { PartyProfile } from './party-profile-actions'
import './party-ledgers.css'

type Filters = {
  section?: string
  q?: string
  party?: string
  ledgerType?: string
  offset?: string
}

type OutstandingRow = {
  id: string
  party_id: string
  party_name: string
  invoice_number: string
  invoice_date: string
  invoice_total: string
  returned: string
  settled: string
  outstanding: string
  age_days: number
}

type StatementRow = {
  reference: string
  date: string
  invoice: string
  type: string
  increase: string
  decrease: string
  balance: string
}

type Party = {
  id: string
  name: string
}

function money(value:string) {

  const [whole,decimal=''] = String(value).split('.')

  return whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,','
  )+'.'+decimal.padEnd(2,'0')
}

export default async function PartyLedgerWorkspace({
  filters,
}:{
  filters:Filters
}) {

  const {supabase,user,staff}=await getStaffSession()

  if (!user || !staff ||
      !['Accounts Officer','Super Admin']
        .includes(staff.role)) return null

  const {data:allowed,error:authError}=
    await supabase.rpc('can_access_accounts')

  if(authError || allowed!==true) return null

  const section=filters.section==='payables'
    ?'payables'
    :filters.section==='parties'
      ?'parties'
      :'receivables'

  const type=
    section==='payables' ||
    (section==='parties'&&filters.ledgerType==='AP')
      ?'AP':'AR'

  const q=typeof filters.q==='string'
    ?filters.q.slice(0,200):''

  const rawOffset=Number(filters.offset||0)

  const offset=
    Number.isInteger(rawOffset)&&
    rawOffset>=0&&rawOffset<=1000000
      ?rawOffset:0

  const party=
    typeof filters.party==='string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(filters.party)
      ?filters.party:''

  function url(patch:Record<string,string>) {

    return '/accounts?'+new URLSearchParams({
      section,
      ledgerType:type,
      q,
      party,
      offset:'0',
      ...patch,
    }).toString()
  }

  function pagination(count:number) {

    return (
      <div className="party-pagination no-party-print">

        {offset>0&&(
          <Link href={url({
            offset:String(Math.max(0,offset-50))
          })}>
            Previous
          </Link>
        )}

        <span>
          {count
            ?`${offset+1}–${Math.min(offset+50,count)} of ${count}`
            :'0 records'}
        </span>

        {offset+50<count&&(
          <Link href={url({
            offset:String(offset+50)
          })}>
            Next
          </Link>
        )}

      </div>
    )
  }


  // RECEIVABLE AND PAYABLE REPORTS

  if(section!=='parties') {

    const {data,error}=await supabase.rpc(
      'finance_get_outstanding_report',
      {
        p_type:type,
        p_search:q,
        p_offset:offset,
      }
    )

    if(error||!data||!Array.isArray(data.rows))
      return (
        <section className="fin-card">
          Unable to load outstanding balances.
        </section>
      )

    const rows=data.rows as OutstandingRow[]

    return (
      <div className="party-workspace">

        <section className="fin-card">

          <p className="party-eyebrow">
            {type==='AR'
              ?'CUSTOMER RECEIVABLES'
              :'SUPPLIER PAYABLES'}
          </p>

          <h2>
            PKR {money(data.total_outstanding)}
          </h2>

          <p>
            {q?'Filtered':'Total'} outstanding ERP balance
            · {data.count} invoices
          </p>

          <p className="party-warning">
            New ERP transactions only.
            Historical balances are not included.
          </p>

        </section>

        <section className="fin-card">

          <h2>Outstanding Invoices</h2>

          <form method="get" className="party-search">

            <input type="hidden"
              name="section" value={section}/>

            <input name="q"
              maxLength={200}
              defaultValue={q}
              placeholder="Search party or invoice number"/>

            <button type="submit">Search</button>

            <Link href={url({q:''})}>Reset</Link>

          </form>

          <div className="party-table">

            <table>

              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Party</th>
                  <th>Invoice Total</th>
                  <th>Returns</th>
                  <th>Settled</th>
                  <th>Outstanding</th>
                  <th>Age (Days)</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>

                {rows.map(r=>(

                  <tr key={r.id}>

                    <td>{r.invoice_number}</td>
                    <td>{r.invoice_date}</td>

                    <td>
                      <Link href={url({
                        section:'parties',
                        party:r.party_id,
                        q:r.party_name,
                      })}>
                        {r.party_name}
                      </Link>
                    </td>

                    <td>{money(r.invoice_total)}</td>
                    <td>{money(r.returned)}</td>
                    <td>{money(r.settled)}</td>

                    <td className="party-balance">
                      {money(r.outstanding)}
                    </td>

                    <td>{r.age_days}</td>

                    <td>
                      <Link href={
                        '/accounts?section=bank&voucherView='+
                        (type==='AR'?'receipt':'payment')
                      }>
                        {type==='AR'?'Collect':'Pay'}
                      </Link>
                    </td>

                  </tr>

                ))}

                {!rows.length&&(
                  <tr>
                    <td colSpan={9}>
                      No outstanding invoices found.
                    </td>
                  </tr>
                )}

              </tbody>

            </table>

          </div>

          {pagination(Number(data.count))}

          <small>
            All amounts in PKR. Age means days
            since invoice date, not days overdue.
          </small>

        </section>

      </div>
    )
  }


  let partyProfile:PartyProfile|null=null

  if(party) {

    const {data,error}=await supabase.rpc(
      'finance_get_party_profile',
      {p_id:party}
    )

    if(!error&&data)
      partyProfile=data as PartyProfile
  }

  // PARTY SEARCH AND INDIVIDUAL LEDGERS

  const {data:partyData,error:partyError}=
    await supabase.rpc(
      'finance_get_sales_parties',
      {
        p_search:q,
        p_offset:party?0:offset,
      }
    )

  const parties=Array.isArray(partyData)
    ?partyData as Party[]:[]

  const selected=parties.find(p=>p.id===party)

  let statement:any=null

  if(party) {

    const {data,error}=await supabase.rpc(
      'finance_get_party_statement',
      {
        p_party:party,
        p_type:type,
        p_offset:offset,
      }
    )

    if(!error&&data&&Array.isArray(data.rows))
      statement=data
  }

  return (
    <div className="party-workspace">

      <PartyProfileEditor
        key={partyProfile
          ?partyProfile.id+':'+partyProfile.version
          :'new'}
        selected={partyProfile}
      />

      <section className="fin-card no-party-print">

        <h2>Search Party Accounts</h2>

        <form method="get" className="party-search">

          <input type="hidden"
            name="section" value="parties"/>

          <input type="hidden"
            name="ledgerType" value={type}/>

          <input
            name="q"
            maxLength={200}
            defaultValue={q}
            placeholder="Customer, supplier or travel agent"
          />

          <button type="submit">Search</button>

        </form>

        {partyError&&(
          <p>Unable to search party accounts.</p>
        )}

        <div className="party-results">

          {parties.map(p=>(
            <Link
              key={p.id}
              className={p.id===party?'selected':''}
              href={url({
                party:p.id,
                q:p.name,
              })}
            >
              {p.name}
            </Link>
          ))}

        </div>

        {!party&&(
          <div className="party-pagination">

            {offset>0&&(
              <Link href={url({
                offset:String(Math.max(0,offset-50))
              })}>Previous</Link>
            )}

            {parties.length===50&&(
              <Link href={url({
                offset:String(offset+50)
              })}>Next</Link>
            )}

          </div>
        )}

      </section>

      {party&&(

        <>

        <section className="fin-card no-party-print">

          <div className="party-tabs">

            <Link
              className={type==='AR'?'selected':''}
              href={url({ledgerType:'AR'})}>
              Customer Ledger
            </Link>

            <Link
              className={type==='AP'?'selected':''}
              href={url({ledgerType:'AP'})}>
              Supplier Ledger
            </Link>

          </div>

        </section>

        {!statement?(
          <section className="fin-card">
            Unable to load party statement.
          </section>
        ):(

          <section className="fin-card party-print-area">

            <div className="party-statement-header">

              <div>

                <img src="/logo.png"
                  alt="AIMA CONCERNS"/>

                <p>AIMA CONCERNS · Accounts & Finance</p>

                <h2>
                  {partyProfile?.name||selected?.name||'Party '+party}
                </h2>

                <p>
                  {type==='AR'
                    ?'Customer Account Statement'
                    :'Supplier Account Statement'}
                </p>

              </div>

              <PartyStatementPrint/>

            </div>

            <div className="party-summary-grid">

              <div>

                <small>Total Invoiced</small>

                <strong>
                  PKR {money(statement.total_increase)}
                </strong>

              </div>

              <div>

                <small>Total Credits / Settlements</small>

                <strong>
                  PKR {money(statement.total_decrease)}
                </strong>

              </div>

              <div>

                <small>Outstanding Balance</small>

                <strong>
                  PKR {money(statement.balance)}
                </strong>

              </div>

            </div>

            <p className="party-warning">
              New ERP transactions only.
              Legacy opening balances not included.
            </p>

            <p>
              Statement page {Math.floor(offset/50)+1}
              · {statement.count} total transactions
            </p>

            <div className="party-table">

              <table>

                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Invoice</th>
                    <th>Transaction</th>
                    <th>
                      {type==='AR'?'Debit':'Credit'}
                    </th>
                    <th>
                      {type==='AR'?'Credit':'Debit'}
                    </th>
                    <th>Balance</th>
                  </tr>
                </thead>

                <tbody>

                  {(statement.rows as StatementRow[])
                    .map((r,i)=>(

                      <tr key={r.reference+'-'+i}>

                        <td>{r.date}</td>
                        <td>{r.reference}</td>
                        <td>{r.invoice}</td>
                        <td>{r.type}</td>

                        <td>{money(r.increase)}</td>
                        <td>{money(r.decrease)}</td>

                        <td className="party-balance">
                          {money(r.balance)}
                        </td>

                      </tr>

                    ))}

                  {!statement.rows.length&&(
                    <tr>
                      <td colSpan={7}>
                        No ERP transactions recorded.
                      </td>
                    </tr>
                  )}

                </tbody>

              </table>

            </div>

            {pagination(Number(statement.count))}

            <small>
              All amounts in PKR.
              Printed statement covers this page only.
            </small>

          </section>

        )}

        </>

      )}

    </div>
  )
}
