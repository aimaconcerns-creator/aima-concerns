import Link from 'next/link'
import { notFound } from 'next/navigation'
import { montserrat } from '@/lib/local-montserrat'
import { createClient } from '@/utils/supabase/server'
import SiteHeader from '@/components/SiteHeader'
import { flightDuration, formatDuration } from '@/lib/flightTime'

const clock = (s: string) => s.slice(11, 16)

const dayLabel = (s: string) =>
  new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

const duration = (
  o: string,
  dep: string,
  d: string,
  arr: string
) => {
  const m = flightDuration(o, dep, d, arr)

  return m !== null && Number.isFinite(m) && m > 0
    ? formatDuration(m)
    : 'Duration unavailable'
}

const nextDay = (a: string, b: string) => {
  const days = Math.round(
    (
      Date.parse(b.slice(0, 10) + 'T00:00:00Z') -
      Date.parse(a.slice(0, 10) + 'T00:00:00Z')
    ) / 86400000
  )

  return Number.isFinite(days) && days !== 0
    ? days > 0 ? `+${days}` : String(days)
    : ''
}

export default async function TicketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()

  const { data: t } = await supabase
    .from('tickets')
    .select('*, airlines(name, logo_url)')
    .eq('id', id)
    .maybeSingle()

  if (!t) notFound()

  const a = Array.isArray(t.airlines)
    ? t.airlines[0]
    : t.airlines

  const soldOut =
    t.status === 'Sold Out' || t.available_seats <= 0

  const closed =
    t.status === 'Booking Closed' || t.status === 'Departed'

  const canBook = !soldOut && !closed
  const low = canBook && t.available_seats <= 5

  const segs: any[] = Array.isArray(t.segments)
    ? t.segments.filter(
        (s: any) =>
          s &&
          typeof s.origin === 'string' &&
          typeof s.destination === 'string' &&
          typeof s.departure_datetime === 'string' &&
          typeof s.arrival_datetime === 'string' &&
          s.departure_datetime &&
          s.arrival_datetime
      )
    : []

  const isMulti = segs.length > 0

  const allFlights = [
    t.flight_number,
    ...segs.map((s: any) => s.flight_number),
  ].filter(Boolean).join(' / ')

  const Leg = ({
    title,
    o,
    d,
    dep,
    arr,
    flight,
  }: {
    title: string
    o: string
    d: string
    dep: string
    arr: string
    flight?: string
  }) => (
    <div className="td-leg">

      <div className="td-legtitle">
        {title}
        {flight ? ` · ${flight}` : ''}
      </div>

      <div className="td-legrow">

        <div className="td-time">
          <small className="td-label">Departure</small>
          <strong>{clock(dep)}</strong>
          <span>{o}</span>
          <em>{dayLabel(dep)}</em>
        </div>

        <div className="td-mid">
          <span>{duration(o, dep, d, arr)}</span>
          <div className="td-line"><i /></div>
          <small>Flight duration</small>
        </div>

        <div className="td-time" style={{ textAlign: 'right' }}>
          <small className="td-label">Arrival</small>
          <strong>
            {clock(arr)}
            {nextDay(dep, arr) && (
              <sup>{nextDay(dep, arr)}</sup>
            )}
          </strong>
          <span>{d}</span>
          <em>{dayLabel(arr)}</em>
        </div>

      </div>
    </div>
  )

  return (
    <div
      className={montserrat.className}
      style={{ background: '#eef2f7', minHeight: '100vh' }}
    >

      <style>{`
        .td-hero {
          background: linear-gradient(135deg, #0d1b2a 0%, #12335f 100%);
          border-bottom: 4px solid #d9a441;
          color: #fff;
          padding: 40px 20px 70px;
          text-align: center;
        }

        .td-hero h1 {
          margin: 0;
          font-size: clamp(24px, 4vw, 38px);
          font-weight: 800;
        }

        .td-hero p {
          margin: 10px 0 0;
          color: #c9d8e8;
          font-size: 15px;
        }

        .td-hero p.td-more {
          margin-top: 6px;
          font-size: 14px;
          color: #d9a441;
          font-weight: 600;
        }

        .td-wrap {
          max-width: 980px;
          margin: -40px auto 0;
          padding: 0 16px 50px;
          display: flex;
          gap: 20px;
          flex-wrap: wrap;
          align-items: flex-start;
        }

        .td-main {
          flex: 2 1 460px;
          min-width: 0;
        }

        .td-side {
          flex: 1 1 280px;
          min-width: 0;
        }

        .td-box {
          background: #fff;
          border-radius: 12px;
          padding: 22px;
          box-shadow: 0 6px 20px rgba(13,27,42,0.10);
          border-top: 4px solid #d9a441;
          margin-bottom: 18px;
        }

        .td-airline {
          display: flex;
          align-items: center;
          gap: 12px;
          font-weight: 700;
          color: #12335f;
          font-size: 16px;
          flex-wrap: wrap;
        }

        .td-airline img {
          width: 40px;
          height: 40px;
          object-fit: contain;
        }

        .td-chip {
          font-size: 11px;
          background: #eaf0f7;
          color: #12335f;
          padding: 4px 10px;
          border-radius: 12px;
          font-weight: 700;
        }

        .td-chip.warn {
          background: #fdf1dc;
          color: #986318;
        }

        .td-leg {
          padding: 18px 0;
        }

        .td-leg + .td-leg {
          border-top: 1px dashed #dfe6ec;
        }

        .td-legtitle {
          font-size: 12px;
          font-weight: 800;
          color: #2f7f7a;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          margin-bottom: 12px;
        }

        .td-legrow {
          display: flex;
          align-items: center;
          gap: 16px;
        }

        .td-time {
          flex: 1;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .td-label {
          display: block;
          color: #64748b;
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 5px;
        }

        .td-time strong {
          display: block;
          font-size: 26px;
          color: #12335f;
          font-weight: 800;
        }

        .td-time sup {
          font-size: 11px;
          color: #d9534f;
          margin-left: 3px;
        }

        .td-time span {
          display: block;
          font-size: 14px;
          color: #12335f;
          font-weight: 600;
        }

        .td-time em {
          display: block;
          font-size: 12px;
          color: #64748b;
          font-style: normal;
          margin-top: 5px;
        }

        .td-mid {
          flex: 1;
          min-width: 75px;
          text-align: center;
          font-size: 12px;
          color: #12335f;
          font-weight: 700;
        }

        .td-mid small {
          color: #2f7f7a;
          font-size: 10px;
          font-weight: 600;
        }

        .td-line {
          height: 2px;
          background: #c9d3dc;
          margin: 8px 0;
          position: relative;
        }

        .td-line i {
          position: absolute;
          right: 0;
          top: -3px;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #d9a441;
        }

        .td-local {
          background: #edf6f3;
          color: #0d3b47;
          padding: 10px 12px;
          font-size: 11px;
          border-radius: 7px;
          line-height: 1.5;
          margin: 8px 0 0;
        }

        .td-h {
          margin: 0 0 12px;
          color: #12335f;
          font-size: 16px;
          font-weight: 800;
        }

        .td-fare {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 0;
          border-bottom: 1px solid #eef1f4;
          color: #12335f;
          font-size: 14px;
        }

        .td-fare:last-of-type {
          border-bottom: none;
        }

        .td-fare b {
          font-weight: 800;
        }

        .td-info {
          color: #5b6b7e;
          font-size: 14px;
          line-height: 1.6;
          margin: 0;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .td-btn {
          display: block;
          text-align: center;
          margin-top: 16px;
          padding: 14px;
          background: #12335f;
          color: #fff;
          text-decoration: none;
          font-weight: 800;
          font-size: 15px;
          border-radius: 8px;
        }

        .td-btn:hover {
          background: #d9a441;
          color: #12335f;
        }

        .td-btn.off {
          background: #b8c2cc;
          color: #fff;
          cursor: not-allowed;
        }

        .td-btn.off:hover {
          background: #b8c2cc;
          color: #fff;
        }

        .td-back {
          display: inline-block;
          margin-bottom: 14px;
          color: #12335f;
          font-size: 13px;
          font-weight: 700;
          text-decoration: none;
        }

        .td-note {
          font-size: 12px;
          color: #64748b;
          margin: 12px 0 0;
          text-align: center;
          line-height: 1.6;
        }

        @media (max-width: 720px) {
          .td-wrap {
            gap: 8px;
          }

          .td-box {
            padding: 16px;
          }

          .td-legrow {
            gap: 8px;
          }

          .td-time strong {
            font-size: 21px;
          }

          .td-time span {
            font-size: 12px;
          }

          .td-time em {
            font-size: 10px;
          }

          .td-mid {
            min-width: 65px;
            font-size: 11px;
          }

          .td-side .td-box {
            margin-top: 0 !important;
          }
        }

      `}</style>

      <SiteHeader />

      <div className="td-hero">

        <h1>{t.origin} → {t.destination}</h1>

        {isMulti && (
          <p className="td-more">
            {segs.map(
              (s: any) => `${s.origin} → ${s.destination}`
            ).join('  •  ')}
          </p>
        )}

        <p>
          {a?.name || 'Airline'}
          {allFlights ? ` · ${allFlights}` : ''}
        </p>

      </div>

      <div className="td-wrap">

        <div className="td-main">

          <Link href="/tickets" className="td-back">
            ← Back to all flights
          </Link>

          <div className="td-box">

            <div className="td-airline">

              {a?.logo_url && (
                <img src={a.logo_url} alt={a.name} />
              )}

              <span>{a?.name || 'Airline'}</span>

              <span className="td-chip">
                {t.ticket_type}
              </span>

              {t.baggage_allowance && (
                <span className="td-chip">
                  Baggage {t.baggage_allowance}
                </span>
              )}

              {low && (
                <span className="td-chip warn">
                  Only {t.available_seats} seats left
                </span>
              )}

            </div>

            <Leg
              title={isMulti ? 'Flight 1' : 'Outbound'}
              o={t.origin}
              d={t.destination}
              dep={t.departure_datetime}
              arr={t.arrival_datetime}
              flight={t.flight_number}
            />

            {segs.map((s: any, i: number) => (
              <Leg
                key={i}
                title={`Flight ${i + 2}`}
                o={s.origin}
                d={s.destination}
                dep={s.departure_datetime}
                arr={s.arrival_datetime}
                flight={s.flight_number}
              />
            ))}

            {!isMulti &&
              t.ticket_type === 'Return' &&
              t.return_departure_datetime &&
              t.return_arrival_datetime && (
                <Leg
                  title="Return"
                  o={t.destination}
                  d={t.origin}
                  dep={t.return_departure_datetime}
                  arr={t.return_arrival_datetime}
                  flight={t.return_flight_number}
                />
              )}

            <p className="td-local">
              All times are local to the respective airports.
              Flight durations account for supported airport
              time-zone differences.
            </p>

          </div>

          {t.notes && (
            <div className="td-box">
              <h3 className="td-h">Important Notes</h3>
              <p className="td-info">{t.notes}</p>
            </div>
          )}

        </div>

        <div className="td-side">

          <div className="td-box" style={{ marginTop: 32 }}>

            <h3 className="td-h">Fares (per person)</h3>

            <div className="td-fare">
              <span>Adult</span>
              <b>PKR {Number(t.price).toLocaleString()}</b>
            </div>

            {Number(t.child_price) > 0 && (
              <div className="td-fare">
                <span>Child</span>
                <b>PKR {Number(t.child_price).toLocaleString()}</b>
              </div>
            )}

            {Number(t.infant_price) > 0 && (
              <div className="td-fare">
                <span>Infant</span>
                <b>PKR {Number(t.infant_price).toLocaleString()}</b>
              </div>
            )}

            {canBook ? (
              <Link
                href={`/tickets/${t.id}/book`}
                className="td-btn"
              >
                Book Now
              </Link>
            ) : (
              <span className="td-btn off" aria-disabled="true">
                {soldOut ? 'Sold Out' : 'Booking Closed'}
              </span>
            )}

            {canBook && (
              <p className="td-note">
                Seats are held for 12 hours until payment.
              </p>
            )}

          </div>

        </div>

      </div>

    </div>
  )
}
