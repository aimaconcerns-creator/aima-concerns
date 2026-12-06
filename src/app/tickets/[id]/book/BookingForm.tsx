'use client'

import { useState } from 'react'
import Link from 'next/link'
import { montserrat } from '@/lib/local-montserrat'
import { createClient } from '@/utils/supabase/client'
import SiteHeader from '@/components/SiteHeader'
import { flightDuration, formatDuration } from '@/lib/flightTime'

const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Mstr', 'CHD', 'INF']

const NATIONALITIES = [
  'Pakistani', 'Iraqi', 'Iranian', 'Saudi Arabian', 'Emirati',
  'British', 'American', 'Canadian', 'Australian', 'Turkish', 'Other',
]

type Passenger = {
  title: string
  given_name: string
  surname: string
  date_of_birth: string
  nationality: string
  passport_number: string
  passport_issue_date: string
  passport_expiry_date: string
  remarks: string
}

type FlightLeg = {
  origin: string
  destination: string
  departure_datetime: string
  arrival_datetime: string
  flight_number?: string
}

type Ticket = {
  id: string
  origin: string
  destination: string
  flight_number: string
  airline: string
  airline_logo: string
  ticket_type: string
  departure_datetime: string
  arrival_datetime: string
  return_departure_datetime: string | null
  return_arrival_datetime: string | null
  return_flight_number: string
  segments: FlightLeg[]
  baggage_allowance: string
  notes: string
  price: number
  child_price: number
  infant_price: number
  available_seats: number
}

const emptyPassenger = (given = '', surname = ''): Passenger => ({
  title: '',
  given_name: given,
  surname,
  date_of_birth: '',
  nationality: 'Pakistani',
  passport_number: '',
  passport_issue_date: '',
  passport_expiry_date: '',
  remarks: '',
})

const label = (t: string) =>
  t === 'INF'
    ? 'INF (Infant)'
    : t === 'CHD'
    ? 'CHD (Child)'
    : t

const clock = (s: string) => s.slice(11, 16)

const dayLabel = (s: string) =>
  new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

const dayDifference = (a: string, b: string) => {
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

function ItineraryLeg({
  leg,
  title,
}: {
  leg: FlightLeg
  title: string
}) {
  const minutes = flightDuration(
    leg.origin,
    leg.departure_datetime,
    leg.destination,
    leg.arrival_datetime
  )

  const duration =
    minutes !== null && Number.isFinite(minutes) && minutes > 0
      ? formatDuration(minutes)
      : 'Duration unavailable'

  return (
    <div className="bk-leg">
      <div className="bk-leg-heading">
        <span>{title}</span>
        {leg.flight_number && <span>{leg.flight_number}</span>}
      </div>

      <div className="bk-route">
        <div className="bk-airport">
          <small>Departure</small>
          <strong>{clock(leg.departure_datetime)}</strong>
          <b>{leg.origin}</b>
          <span>{dayLabel(leg.departure_datetime)}</span>
        </div>

        <div className="bk-flight-middle">
          <span>{duration}</span>
          <div className="bk-flight-line">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M21 11L14 8V3a2 2 0 0 0-4 0v5l-7 3v2l7-1v5l-2 2v2l4-1 4 1v-2l-2-2v-5l7 1z"
                transform="rotate(90 12 12)" />
            </svg>
          </div>
          <small>Flight duration</small>
        </div>

        <div className="bk-airport bk-arrival">
          <small>Arrival</small>
          <strong>
            {clock(leg.arrival_datetime)}
            <sup>
              {dayDifference(
                leg.departure_datetime,
                leg.arrival_datetime
              )}
            </sup>
          </strong>
          <b>{leg.destination}</b>
          <span>{dayLabel(leg.arrival_datetime)}</span>
        </div>
      </div>
    </div>
  )
}

export default function BookingForm({
  ticket,
  defaultGiven,
  defaultSurname,
}: {
  ticket: Ticket
  defaultGiven: string
  defaultSurname: string
}) {
  const [passengers, setPassengers] = useState<Passenger[]>([
    emptyPassenger(defaultGiven, defaultSurname),
  ])

  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const [done, setDone] = useState<{
    total: number
    until: string
  } | null>(null)

  const infants = passengers.filter(
    p => p.title === 'INF'
  ).length

  const children = passengers.filter(
    p => p.title === 'CHD'
  ).length

  const adults = passengers.length - infants - children
  const seatsNeeded = adults + children

  const total =
    adults * ticket.price +
    children * ticket.child_price +
    infants * ticket.infant_price

  const depDate = ticket.departure_datetime.slice(0, 10)

  const minExpiry = (() => {
    const d = new Date(depDate + 'T00:00:00Z')
    d.setUTCMonth(d.getUTCMonth() + 6)
    return d.toISOString().slice(0, 10)
  })()

  const minExpiryText = new Date(
    minExpiry + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

  const today = new Date().toISOString().slice(0, 10)

  const legs: FlightLeg[] = [{
    origin: ticket.origin,
    destination: ticket.destination,
    departure_datetime: ticket.departure_datetime,
    arrival_datetime: ticket.arrival_datetime,
    flight_number: ticket.flight_number,
  }]

  if (
    ticket.ticket_type === 'Return' &&
    ticket.return_departure_datetime &&
    ticket.return_arrival_datetime
  ) {
    legs.push({
      origin: ticket.destination,
      destination: ticket.origin,
      departure_datetime: ticket.return_departure_datetime,
      arrival_datetime: ticket.return_arrival_datetime,
      flight_number: ticket.return_flight_number,
    })
  }

  if (
    ticket.ticket_type === 'Multi City' &&
    Array.isArray(ticket.segments)
  ) {
    legs.push(
      ...ticket.segments.filter(
        s => s &&
          typeof s.origin === 'string' &&
          typeof s.destination === 'string' &&
          typeof s.departure_datetime === 'string' &&
          typeof s.arrival_datetime === 'string' &&
          s.departure_datetime.length > 0 &&
          s.arrival_datetime.length > 0
      )
    )
  }

  let ruleProblem = ''

  if (adults < 1) {
    ruleProblem = 'Each booking needs at least one adult passenger.'
  } else if (infants > adults) {
    ruleProblem = 'There cannot be more infants than adults in one booking.'
  } else if (seatsNeeded > ticket.available_seats) {
    ruleProblem = `Only ${ticket.available_seats} seat(s) are left on this flight.`
  }

  const update = (
    i: number,
    field: keyof Passenger,
    value: string
  ) => {
    setPassengers(prev =>
      prev.map((p, idx) =>
        idx === i ? { ...p, [field]: value } : p
      )
    )
  }

  const addPerson = () => {
    if (passengers.length >= 4) return
    setPassengers(prev => [...prev, emptyPassenger()])
  }

  const removePerson = (i: number) => {
    setPassengers(prev =>
      prev.filter((_, idx) => idx !== i)
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (loading) return

    setMessage('')

    if (ruleProblem) {
      setMessage(ruleProblem)
      return
    }

    if (!phone.trim()) {
      setMessage('Please enter a contact phone number.')
      return
    }

    setLoading(true)

    try {
      const supabase = createClient()

      const { error } = await supabase.rpc(
        'create_ticket_booking',
        {
          p_ticket_id: ticket.id,
          p_passengers: passengers,
          p_phone_number: phone.trim(),
        }
      )

      if (error) {
        setMessage(error.message)
        return
      }

      const until = new Date(
        Date.now() + 12 * 60 * 60 * 1000
      ).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })

      setDone({ total, until })

    } catch {
      setMessage(
        'We could not verify the reservation result. Please check My Bookings before trying again.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className={montserrat.className}
      style={{
        background: '#f2f7f5',
        minHeight: '100vh',
        color: '#12335f',
      }}
    >
      <style>{`
        .bk-hero {
          background: linear-gradient(
            125deg,
            #0d3b47 0%,
            #2f7f7a 65%,
            #5FAE8C 100%
          );
          color: #fff;
          padding: 34px 5% 42px;
          border-bottom: 3px solid #d9a441;
        }

        .bk-hero-in {
          max-width: 1100px;
          margin: 0 auto;
        }

        .bk-back {
          color: #fff;
          text-decoration: none;
          font-size: 13px;
          font-weight: 600;
        }

        .bk-hero h1 {
          margin: 18px 0 0;
          font-size: clamp(24px, 4vw, 36px);
          font-weight: 700;
          letter-spacing: -0.7px;
        }

        .bk-hero p {
          margin: 9px 0 0;
          color: #e1f3ec;
          font-size: 14px;
        }

        .bk-wrap {
          max-width: 1100px;
          margin: 28px auto 0;
          padding: 0 20px 50px;
          display: grid;
          grid-template-columns: minmax(0, 1fr) 320px;
          gap: 24px;
          align-items: start;
        }

        .bk-box {
          background: #fff;
          border-radius: 16px;
          padding: 24px;
          border: 1px solid #e0eae5;
          box-shadow: 0 4px 18px rgba(13,59,71,0.04);
          margin-bottom: 20px;
        }

        .bk-ph {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 18px;
          gap: 12px;
        }

        .bk-ph h2 {
          margin: 0;
          color: #0d3b47;
          font-size: 18px;
          font-weight: 700;
        }

        .bk-kicker {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 1.4px;
          text-transform: uppercase;
          color: #2f7f7a;
          margin-bottom: 7px;
        }

        .bk-airline {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 14px;
        }

        .bk-airline img {
          width: 42px;
          height: 42px;
          object-fit: contain;
        }

        .bk-airline-name {
          font-weight: 700;
          color: #0d3b47;
          font-size: 15px;
        }

        .bk-chip {
          display: inline-block;
          color: #23645e;
          background: #e9f4ee;
          padding: 5px 10px;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 600;
        }

        .bk-leg {
          padding: 18px 0;
          border-top: 1px solid #e5ede9;
        }

        .bk-leg-heading {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 700;
          color: #2f7f7a;
          text-transform: uppercase;
          letter-spacing: 0.7px;
          margin-bottom: 14px;
        }

        .bk-route {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(65px, 0.8fr) minmax(0, 1fr);
          gap: 12px;
          align-items: center;
        }

        .bk-airport {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .bk-airport small {
          display: block;
          color: #647d80;
          font-size: 10px;
          margin-bottom: 5px;
        }

        .bk-airport strong {
          display: block;
          font-size: 27px;
          color: #0d3b47;
          font-weight: 700;
          line-height: 1.3;
        }

        .bk-airport strong sup {
          font-size: 11px;
          color: #a36120;
          margin-left: 3px;
        }

        .bk-airport b {
          display: block;
          font-size: 13px;
          margin-top: 5px;
          color: #12335f;
        }

        .bk-airport span {
          display: block;
          font-size: 11px;
          color: #647d80;
          margin-top: 5px;
          line-height: 1.5;
        }

        .bk-arrival {
          text-align: right;
        }

        .bk-flight-middle {
          text-align: center;
          color: #2f7f7a;
          font-size: 11px;
          font-weight: 700;
        }

        .bk-flight-middle small {
          font-size: 10px;
          font-weight: 500;
          color: #647d80;
        }

        .bk-flight-line {
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          height: 28px;
        }

        .bk-flight-line::before {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          border-top: 1px dashed #9bbeb2;
        }

        .bk-flight-line svg {
          position: relative;
          background: #fff;
          padding: 0 5px;
          color: #2f7f7a;
        }

        .bk-local {
          border-radius: 9px;
          background: #edf6f1;
          color: #365f59;
          padding: 11px 14px;
          font-size: 11px;
          line-height: 1.6;
          margin: 4px 0 0;
        }

        .bk-flight-notes {
          color: #526e70;
          font-size: 13px;
          line-height: 1.8;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          margin: 0;
        }

        .bk-rm {
          background: none;
          border: none;
          color: #b84343;
          font-weight: 600;
          font-size: 13px;
          cursor: pointer;
          font-family: inherit;
        }

        .bk-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 16px;
        }

        .bk-full {
          grid-column: 1 / -1;
        }

        .bk-box label {
          display: block;
          color: #12335f;
          font-size: 12px;
          font-weight: 600;
          margin-bottom: 7px;
        }

        .bk-in {
          width: 100%;
          height: 46px;
          padding: 0 12px;
          border: 1px solid #d5e3dd;
          border-radius: 9px;
          font-size: 14px;
          color: #12335f;
          background: #fbfdfc;
          font-family: inherit;
          outline: none;
          box-sizing: border-box;
          color-scheme: light;
        }

        .bk-in::placeholder {
          color: #73878a;
          opacity: 1;
        }

        .bk-in:focus {
          border-color: #2f7f7a;
          box-shadow: 0 0 0 3px rgba(47,127,122,0.10);
        }

        .bk-hint {
          color: #647d80;
          font-size: 11px;
          margin: 6px 0 0;
          line-height: 1.5;
        }

        .bk-add {
          width: 100%;
          padding: 15px;
          border: 1px dashed #5FAE8C;
          background: #edf6f1;
          color: #0d3b47;
          border-radius: 12px;
          font-weight: 700;
          font-size: 14px;
          cursor: pointer;
          font-family: inherit;
        }

        .bk-add:disabled {
          opacity: 0.6;
          cursor: default;
        }

        .bk-side {
          position: sticky;
          top: 90px;
        }

        .bk-summary-heading {
          margin: 0 0 16px;
          color: #0d3b47;
          font-size: 20px;
          font-weight: 700;
        }

        .bk-line {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 12px 0;
          border-top: 1px solid #e9efeb;
          color: #536b70;
          font-size: 13px;
        }

        .bk-line b {
          color: #12335f;
        }

        .bk-total {
          border-top: 1px solid #d9e7df;
          padding-top: 18px;
          margin-top: 8px;
        }

        .bk-total span {
          display: block;
          color: #647d80;
          font-size: 12px;
          font-weight: 600;
          margin-bottom: 6px;
        }

        .bk-total b {
          display: block;
          color: #0d3b47;
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.6px;
        }

        .bk-btn {
          width: 100%;
          min-height: 52px;
          margin-top: 18px;
          padding: 13px;
          border: none;
          border-radius: 10px;
          background: linear-gradient(110deg, #0d3b47, #2f7f7a);
          color: #fff;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          font-family: inherit;
          transition: opacity .2s;
        }

        .bk-btn:hover {
          opacity: .88;
        }

        .bk-btn:disabled {
          opacity: .5;
          cursor: default;
        }

        .bk-warn {
          background: #fff4f2;
          color: #a83232;
          border: 1px solid #f3c9c3;
          border-radius: 9px;
          padding: 12px;
          font-size: 12px;
          line-height: 1.6;
          margin-top: 14px;
        }

        .bk-note {
          color: #647d80;
          font-size: 11px;
          text-align: center;
          margin: 14px 0 0;
          line-height: 1.7;
        }

        .bk-done {
          max-width: 560px;
          margin: 50px auto 0;
          padding: 0 20px;
        }

        .bk-done .bk-box {
          text-align: center;
          padding: 40px 30px;
        }

        .bk-tick {
          width: 70px;
          height: 70px;
          border-radius: 50%;
          background: #e5f3eb;
          color: #2f7f7a;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 18px;
        }

        .bk-link {
          display: inline-block;
          margin-top: 10px;
          padding: 13px 26px;
          border-radius: 10px;
          background: #2f7f7a;
          color: #fff;
          text-decoration: none;
          font-weight: 700;
        }

        @media (max-width: 860px) {
          .bk-wrap {
            grid-template-columns: minmax(0, 1fr);
            gap: 18px;
          }

          .bk-side {
            position: static;
          }
        }

        @media (max-width: 480px) {
          .bk-wrap {
            padding: 0 12px 35px;
            margin-top: 18px;
          }

          .bk-box {
            padding: 16px;
          }

          .bk-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .bk-route {
            gap: 7px;
          }

          .bk-airport strong {
            font-size: 22px;
          }

          .bk-airport b {
            font-size: 11px;
          }

          .bk-airport span {
            font-size: 10px;
          }

          .bk-flight-middle {
            font-size: 10px;
          }

          .bk-flight-middle small {
            font-size: 9px;
          }
        }
      `}</style>

      <SiteHeader />

      {done ? (
        <div className="bk-done">
          <div className="bk-box">
            <div className="bk-tick">
              <svg
                width="34"
                height="34"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12l5 5 9-10" />
              </svg>
            </div>

            <h2 style={{ color: '#0d3b47', margin: 0 }}>
              Seats Reserved
            </h2>

            <p style={{
              color: '#647d80',
              lineHeight: 1.7,
              margin: '14px 0 6px',
            }}>
              Your booking for{' '}
              <b style={{ color: '#12335f' }}>
                {ticket.origin} → {ticket.destination}
              </b>{' '}
              is on hold.
            </p>

            <p style={{
              color: '#0d3b47',
              fontSize: 30,
              fontWeight: 800,
              margin: '6px 0',
            }}>
              PKR {done.total.toLocaleString()}
            </p>

            <p style={{
              color: '#a83232',
              fontWeight: 600,
              margin: '4px 0 18px',
            }}>
              Estimated payment deadline: {done.until}.
              Check My Bookings for the exact expiry time.
            </p>

            <Link href="/dashboard" className="bk-link">
              Go to Dashboard
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="bk-hero">
            <div className="bk-hero-in">
              <Link
                href={`/tickets/${ticket.id}`}
                className="bk-back"
              >
                ← Back to flight
              </Link>

              <h1>Complete your booking</h1>

              <p>
                {ticket.origin} → {ticket.destination}
                {' · '}{ticket.ticket_type}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="bk-wrap">

            <div>

              <section className="bk-box">
                <div className="bk-kicker">
                  Your journey
                </div>

                <div className="bk-ph">
                  <h2>Flight itinerary</h2>
                </div>

                <div className="bk-airline">
                  {ticket.airline_logo && (
                    <img
                      src={ticket.airline_logo}
                      alt={ticket.airline}
                    />
                  )}

                  <span className="bk-airline-name">
                    {ticket.airline}
                  </span>

                  <span className="bk-chip">
                    {ticket.ticket_type}
                  </span>

                  {ticket.baggage_allowance && (
                    <span className="bk-chip">
                      Baggage: {ticket.baggage_allowance}
                    </span>
                  )}
                </div>

                {legs.map((leg, i) => (
                  <ItineraryLeg
                    key={i}
                    leg={leg}
                    title={
                      ticket.ticket_type === 'Multi City'
                        ? `Flight ${i + 1}`
                        : i === 0
                        ? 'Outbound flight'
                        : 'Return flight'
                    }
                  />
                ))}

                <p className="bk-local">
                  All departure and arrival times are local
                  to the respective airports.
                </p>
              </section>

              {ticket.notes && (
                <section className="bk-box">
                  <div className="bk-ph">
                    <h2>Important flight information</h2>
                  </div>

                  <p className="bk-flight-notes">
                    {ticket.notes}
                  </p>
                </section>
              )}

              <section className="bk-box">
                <div className="bk-kicker">
                  Booking contact
                </div>

                <div className="bk-ph">
                  <h2>Contact information</h2>
                </div>

                <label htmlFor="contact-phone">
                  Contact Phone Number
                </label>

                <input
                  id="contact-phone"
                  className="bk-in"
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="e.g. +92 300 1234567"
                  required
                />
              </section>

              {passengers.map((p, i) => (
                <section key={i} className="bk-box">

                  <div className="bk-kicker">
                    Traveller details
                  </div>

                  <div className="bk-ph">
                    <h2>Passenger {i + 1}</h2>

                    {i > 0 && (
                      <button
                        type="button"
                        className="bk-rm"
                        onClick={() => removePerson(i)}
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="bk-grid">

                    <div>
                      <label>Title</label>
                      <select
                        className="bk-in"
                        value={p.title}
                        onChange={e =>
                          update(i, 'title', e.target.value)
                        }
                        required
                      >
                        <option value="">Select</option>

                        {TITLES.map(t => (
                          <option key={t} value={t}>
                            {label(t)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label>Given Name</label>
                      <input
                        className="bk-in"
                        type="text"
                        value={p.given_name}
                        onChange={e =>
                          update(i, 'given_name', e.target.value)
                        }
                        required
                      />
                    </div>

                    <div>
                      <label>Surname</label>
                      <input
                        className="bk-in"
                        type="text"
                        value={p.surname}
                        onChange={e =>
                          update(i, 'surname', e.target.value)
                        }
                        required
                      />
                    </div>

                    <div>
                      <label>Date of Birth</label>
                      <input
                        className="bk-in"
                        type="date"
                        max={today}
                        value={p.date_of_birth}
                        onChange={e =>
                          update(i, 'date_of_birth', e.target.value)
                        }
                        required
                      />
                    </div>

                    <div>
                      <label>Nationality</label>
                      <select
                        className="bk-in"
                        value={p.nationality}
                        onChange={e =>
                          update(i, 'nationality', e.target.value)
                        }
                        required
                      >
                        {NATIONALITIES.map(n => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label>Passport Number</label>
                      <input
                        className="bk-in"
                        type="text"
                        value={p.passport_number}
                        onChange={e =>
                          update(i, 'passport_number', e.target.value)
                        }
                        required
                      />
                    </div>

                    <div>
                      <label>Passport Issue Date</label>
                      <input
                        className="bk-in"
                        type="date"
                        max={today}
                        value={p.passport_issue_date}
                        onChange={e =>
                          update(i, 'passport_issue_date', e.target.value)
                        }
                        required
                      />
                    </div>

                    <div>
                      <label>Passport Expiry Date</label>
                      <input
                        className="bk-in"
                        type="date"
                        min={minExpiry}
                        value={p.passport_expiry_date}
                        onChange={e =>
                          update(i, 'passport_expiry_date', e.target.value)
                        }
                        required
                      />

                      <p className="bk-hint">
                        Must be valid until at least {minExpiryText}.
                      </p>
                    </div>

                    <div className="bk-full">
                      <label>Remarks (optional)</label>
                      <input
                        className="bk-in"
                        type="text"
                        value={p.remarks}
                        onChange={e =>
                          update(i, 'remarks', e.target.value)
                        }
                      />
                    </div>

                  </div>
                </section>
              ))}

              <button
                type="button"
                className="bk-add"
                onClick={addPerson}
                disabled={passengers.length >= 4}
              >
                {passengers.length >= 4
                  ? 'Maximum 4 passengers per booking'
                  : '+ Add another traveller'}
              </button>

            </div>

            <aside className="bk-side">

              <section
                className="bk-box"
                style={{ marginBottom: 0 }}
              >
                <div className="bk-kicker">
                  Fare breakdown
                </div>

                <h2 className="bk-summary-heading">
                  Booking summary
                </h2>

                <div className="bk-line">
                  <span>{adults} × Adult</span>
                  <b>
                    PKR {(adults * ticket.price).toLocaleString()}
                  </b>
                </div>

                {children > 0 && (
                  <div className="bk-line">
                    <span>{children} × Child</span>
                    <b>
                      PKR {(children * ticket.child_price).toLocaleString()}
                    </b>
                  </div>
                )}

                {infants > 0 && (
                  <div className="bk-line">
                    <span>{infants} × Infant</span>
                    <b>
                      PKR {(infants * ticket.infant_price).toLocaleString()}
                    </b>
                  </div>
                )}

                <div className="bk-line">
                  <span>Seats required</span>
                  <b>{seatsNeeded}</b>
                </div>

                <div className="bk-total">
                  <span>Total booking amount</span>
                  <b>PKR {total.toLocaleString()}</b>
                </div>

                {ruleProblem && (
                  <div className="bk-warn" role="alert">
                    {ruleProblem}
                  </div>
                )}

                {message && !ruleProblem && (
                  <div className="bk-warn" role="alert">
                    {message}
                  </div>
                )}

                <button
                  type="submit"
                  className="bk-btn"
                  disabled={loading || !!ruleProblem}
                >
                  {loading ? 'Reserving...' : 'Reserve Seats'}
                </button>

                <p className="bk-note">
                  Your seats are held for 12 hours.
                  You must pay from your wallet within that time.
                  Payments are final and cannot be cancelled.
                </p>

              </section>

            </aside>

          </form>
        </>
      )}
    </div>
  )
}
