// Reservations: tables booked over the phone by staff (front and manager apps). Name, phone, people,
// date and time, nothing else. The front app also chimes 30 minutes before (see Chime.tsx).
import { useEffect, useRef, useState } from 'react';
import { Field, PageHeader, Sheet, useSheetClose } from '@shared/ui';
import { newId, store, useNow, type Reservation } from '@shared/data';
import { dayLabel, dayStart, fromInputs, telHref, timeLabel } from '../catering/orders';
import { useAppMode } from '../mode';
import { AlertsCard } from '../catering';
import { useReservations, type Res } from './data';
import { useChimeSound } from './Chime';
import { CHIME_BEFORE_MS, emptyResForm, formFrom, NAME_MAX, past, peopleText, PHONE_MAX, resFields, untilText, upcoming, validateRes, type ResErrors, type ResForm } from './reservations';
import '../catering/catering.css';
import './reservations.css';

const UNDO_MS = 6000;
const SAVE_FAILED = 'Could not save. Please try again.';

export default function Reservations() {
  const front = useAppMode() === 'front';
  const list = useReservations();
  const now = useNow(30_000);
  const today = dayStart(now);
  const [open, setOpen] = useState<string | null>(null); // reservation id, 'new', or closed
  const [editing, setEditing] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const shown = open && open !== 'new' ? list?.find((r) => r.id === open) ?? null : null;
  const [toast, setToast] = useState<{ what: string; name: string; undo: () => Promise<void> } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const showUndo = (what: string, name: string, undo: () => Promise<void>) => {
    clearTimeout(toastTimer.current);
    setToast({ what, name, undo });
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS);
  };
  const sound = useChimeSound();
  const close = () => {
    setOpen(null);
    setEditing(false);
  };

  const groups = list ? upcoming(list, now) : null;
  const earlier = list ? past(list, now) : [];
  const count = groups ? groups.today.length + groups.tomorrow.length + groups.later.length : 0;

  return (
    <main className="t-page c-page" data-testid="reservations">
      <PageHeader
        logo
        title="Reservations"
        action={
          <button className="t-btn accent" onClick={() => setOpen('new')}>
            + Reservation
          </button>
        }
      />
      {/* Front app: browsers keep sound off until the screen is touched, and the reminder chime needs it. */}
      {front && !sound && (
        <button type="button" className="t-btn r-sound" data-testid="sound-off">
          Tap here to turn on the reminder sound
        </button>
      )}
      {/* Front app: a phone alert 30 minutes before reaches the staff even with the app closed. */}
      {front && <AlertsCard />}
      {groups && (
        <div className="t-stack">
          {count === 0 && (
            <div className="t-empty c-empty">
              No reservations coming up.
              <br />
              Tap “+ Reservation” to add one.
            </div>
          )}
          <Group title="Today" list={groups.today} now={now} onOpen={setOpen} />
          <Group title="Tomorrow" list={groups.tomorrow} now={now} onOpen={setOpen} />
          <Group title="Later" list={groups.later} now={now} showDate onOpen={setOpen} />
          {earlier.length > 0 && (
            <button className="t-btn block c-history-toggle" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
              {showPast ? 'Hide past' : `Past and cancelled (${earlier.length})`}
            </button>
          )}
          {showPast && <Group title="Past and cancelled" list={earlier} now={now} showDate onOpen={setOpen} />}
        </div>
      )}

      <Sheet open={open === 'new' || (!!shown && editing)} title={open === 'new' ? 'New reservation' : 'Edit reservation'} onClose={close} confirmClose={dirtyQuestion}>
        {(open === 'new' || (shown && editing)) && <ResFormView key={open!} res={open === 'new' ? null : shown} now={now} onSaved={close} />}
      </Sheet>

      <Sheet open={!!shown && !editing} title="Reservation" onClose={close}>
        {shown && !editing && (
          <Details
            res={shown}
            now={now}
            today={today}
            onEdit={() => setEditing(true)}
            onDone={(what, undo) => {
              close();
              if (what) showUndo(what, shown.name, undo);
            }}
          />
        )}
      </Sheet>

      {toast && (
        <div className="c-toast" role="status">
          <span className="c-toast-text">
            {toast.what}: <b>{toast.name}</b>
          </span>
          <button
            className="t-btn accent"
            onClick={async () => {
              const undo = toast.undo;
              clearTimeout(toastTimer.current);
              setToast(null);
              await undo().catch(() => {});
            }}
          >
            Undo
          </button>
        </div>
      )}
    </main>
  );
}

/** Set while the form has changes, so closing the sheet asks first. */
let formDirty = false;
const dirtyQuestion = () => (formDirty ? 'Discard this reservation?' : null);

function Group({ title, list, now, showDate, onOpen }: { title: string; list: Res[]; now: number; showDate?: boolean; onOpen: (id: string) => void }) {
  if (list.length === 0) return null;
  return (
    <section className="c-group" aria-label={title}>
      <h2 className="c-group-title">{title}</h2>
      <div className="t-stack">
        {list.map((r) => (
          <Card key={r.id} res={r} now={now} showDate={showDate} onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

function Card({ res: r, now, showDate, onOpen }: { res: Res; now: number; showDate?: boolean; onOpen: (id: string) => void }) {
  const soon = r.status === 'booked' && r.dueAt - now <= 2 * 3_600_000 && r.dueAt - now > -30 * 60_000;
  return (
    <button className={'c-card' + (r.status !== 'booked' ? ' done' : '')} onClick={() => onOpen(r.id)} data-testid="reservation-card">
      <span className="c-card-top">
        <span className="c-time">
          {showDate && <span className="c-date">{dayLabel(r.dueAt, now)} · </span>}
          {timeLabel(r.dueAt)}
        </span>
        {r.status === 'arrived' ? (
          <span className="t-badge good">✓ Arrived</span>
        ) : r.status === 'cancelled' ? (
          <span className="t-badge bad">Cancelled</span>
        ) : (
          soon && <span className="t-badge accent">{untilText(r.dueAt, now)}</span>
        )}
      </span>
      <span className="c-name">{r.name}</span>
      <span className="r-card-meta">
        <span className="r-people">{peopleText(r.people)}</span> · {r.phone}
      </span>
    </button>
  );
}

function Details({ res: r, now, today, onEdit, onDone }: { res: Res; now: number; today: number; onEdit: () => void; onDone: (what: string | null, undo: () => Promise<void>) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setStatus = async (status: Reservation['status'], what: string | null) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const before = r.status;
    try {
      await store.updateDoc('reservations', r.id, { status, updatedAt: store.now() });
      onDone(what, () => store.updateDoc('reservations', r.id, { status: before, updatedAt: store.now() }));
    } catch {
      setError(SAVE_FAILED);
      setBusy(false);
    }
  };
  return (
    <div className="t-stack c-summary" data-testid="reservation-details">
      <div className="c-sum-top">
        <span className="c-sum-when">
          {dayLabel(r.dueAt, now)}, {timeLabel(r.dueAt)}
        </span>
        {r.status === 'arrived' && <span className="t-badge good">✓ Arrived</span>}
        {r.status === 'cancelled' && <span className="t-badge bad">Cancelled</span>}
      </div>
      <div className="c-sum-name">{r.name}</div>
      <dl className="c-sum-facts">
        <div>
          <dt>People</dt>
          <dd>{r.people}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{r.phone}</dd>
        </div>
      </dl>
      <a className="t-btn block c-call" href={telHref(r.phone)}>
        Call {r.phone}
      </a>
      {error && (
        <p className="c-err" role="alert">
          {error}
        </p>
      )}
      {r.status === 'booked' && r.dueAt >= today && (
        <button className="t-btn block primary" disabled={busy} onClick={() => setStatus('arrived', 'Arrived')}>
          ✓ They arrived
        </button>
      )}
      {r.status === 'arrived' && (
        <button className="t-btn block" disabled={busy} onClick={() => setStatus('booked', null)}>
          Not arrived yet
        </button>
      )}
      {r.status === 'cancelled' ? (
        <button className="t-btn block" disabled={busy} onClick={() => setStatus('booked', null)}>
          Book it again
        </button>
      ) : (
        <button className="t-btn block" disabled={busy} onClick={onEdit}>
          Edit
        </button>
      )}
      {r.status === 'booked' && (
        <button className="t-btn block danger" disabled={busy} onClick={() => setStatus('cancelled', 'Cancelled')}>
          Cancel reservation
        </button>
      )}
    </div>
  );
}

function ResFormView({ res, now, onSaved }: { res: Res | null; now: number; onSaved: () => void }) {
  const [f, setF] = useState<ResForm>(() => (res ? formFrom(res) : emptyResForm(now)));
  const [errors, setErrors] = useState<ResErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = useSheetClose();
  const start = useRef(f);
  useEffect(() => {
    formDirty = false;
    return () => {
      formDirty = false;
    };
  }, []);
  const set = (k: keyof ResForm, v: string) => {
    const next = { ...f, [k]: v };
    setF(next);
    formDirty = JSON.stringify(next) !== JSON.stringify(start.current);
    if (errors[k]) setErrors({ ...errors, [k]: undefined });
  };
  const save = async () => {
    const e = validateRes(f);
    setErrors(e);
    if (Object.keys(e).length > 0 || busy) return;
    setBusy(true);
    setError('');
    const fields = resFields(f);
    const at = store.now();
    try {
      // Booked (or moved) to a time less than 30 minutes away: the person saving it already knows, so the
      // front app doesn't ring for it. Otherwise a new time brings the reminder back (frontAckFor no longer matches).
      const known = fields.dueAt - at <= CHIME_BEFORE_MS ? fields.dueAt : null;
      if (res) {
        const moved = res.dueAt !== fields.dueAt;
        await store.updateDoc('reservations', res.id, { ...fields, ...(moved ? { frontAckFor: known } : {}), updatedAt: at });
      } else {
        await store.setDoc('reservations', newId(), { ...fields, status: 'booked', frontAckFor: known, createdAt: at, updatedAt: at });
      }
      formDirty = false;
      onSaved();
    } catch {
      setError(SAVE_FAILED);
      setBusy(false);
    }
  };
  const err = (k: keyof ResForm) =>
    errors[k] && (
      <small className="c-err" role="alert">
        {errors[k]}
      </small>
    );
  const at = f.time ? fromInputs(f.date, f.time) : null;
  const pastTime = at !== null && at < store.now() && (!res || f.date !== start.current.date || f.time !== start.current.time);
  return (
    <form
      className="t-stack c-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Name">
        <input className="t-input" maxLength={NAME_MAX} value={f.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name} autoComplete="off" />
        {err('name')}
      </Field>
      <Field label="Number of people">
        <input className="t-input" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} value={f.people} onChange={(e) => set('people', e.target.value.replace(/\D/g, ''))} aria-invalid={!!errors.people} autoComplete="off" />
        {err('people')}
      </Field>
      <Field label="Phone">
        <input className="t-input" type="tel" inputMode="tel" maxLength={PHONE_MAX} value={f.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!errors.phone} autoComplete="off" />
        {err('phone')}
      </Field>
      <div className="t-grid2">
        <Field label="Date">
          <input className="t-input" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} aria-invalid={!!errors.date} />
          {err('date')}
        </Field>
        <Field label="Time">
          <input className="t-input" type="time" value={f.time} onChange={(e) => set('time', e.target.value)} aria-invalid={!!errors.time} />
          {err('time')}
        </Field>
      </div>
      {pastTime && (
        <p className="c-check c-past" role="status">
          This time has already passed. Did you mean tomorrow?
        </p>
      )}
      {error && (
        <p className="c-err" role="alert">
          {error}
        </p>
      )}
      <div className="c-form-foot">
        <button type="submit" className="t-btn block accent" disabled={busy}>
          {busy ? 'Saving…' : res ? 'Save changes' : 'Save reservation'}
        </button>
        <button type="button" className="t-btn block ghost" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
