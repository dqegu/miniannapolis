import { useCallback, useEffect, useState } from 'react';
import { AISLES, AISLE_ORDER, type Aisle, type MarketState, type ShoppingItem } from '@ma/shared';
import * as api from './api';

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const dm = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Shopkeeper({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>🛍️</div>
      <div>
        <div className="speech-name">Shopkeeper Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

type Tab = 'list' | 'pantry';

export function Market() {
  const [week, setWeek] = useState<string | undefined>(undefined);
  const [state, setState] = useState<MarketState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('list');
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getMarket(week));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, [week]);
  useEffect(() => { reload(); }, [reload]);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try { setActErr(null); await fn(); await reload(); } catch (e) { setActErr(e instanceof Error ? e.message : 'Something went wrong'); }
  }, [reload]);

  if (!state) return error ? <p className="ct-error">⚠ {error}. Is the server running?</p> : <p className="ct-muted">Opening the shutters…</p>;
  const done = state.items.length - state.left;
  const greeting = !state.items.length && !state.have.length
    ? 'Nothing on the list yet. Plan some meals at the Restaurant and I’ll work out exactly what to buy.'
    : state.left === 0
      ? 'All ticked off 🛍️ Press “Done shopping” to clear the list.'
      : `${state.left} thing${state.left === 1 ? '' : 's'} to get${state.have.length ? `, and ${state.have.length} you already have` : ''}. Tap 🏠 on anything that’s already in the cupboard and I’ll remember.`;

  return (
    <div className="ct kit">
      <Shopkeeper>{greeting}</Shopkeeper>
      <div className="ct-tabs gym-tabs">
        {([['list', `🛒 List${state.left ? ` · ${state.left}` : ''}`], ['pantry', `🏠 Pantry · ${state.pantry.length}`]] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'list' && (
        <>
          <div className="ct-card">
            <div className="kit-weeknav">
              <button className="ct-chipbtn" onClick={() => setWeek(addDays(state.week, -7))} aria-label="Previous week">◀</button>
              <strong>Meals for {dm(state.week)} – {dm(addDays(state.week, 6))}</strong>
              <button className="ct-chipbtn" onClick={() => setWeek(addDays(state.week, 7))} aria-label="Next week">▶</button>
            </div>
            {state.items.length > 0 && <div className="kit-progress"><span style={{ width: `${(done / state.items.length) * 100}%` }} /></div>}
            <ShopList state={state} act={act} />
            <AddExtra week={state.week} act={act} />
            {done > 0 && <button className="ct-btn kit-done" onClick={() => act(() => api.finishShop(state.week))}>Done shopping</button>}
            {actErr && <p className="ct-error">⚠ {actErr}</p>}
          </div>
          {state.have.length > 0 && (
            <details className="ct-card kit-have">
              <summary>🏠 Already have ({state.have.length})</summary>
              <ul className="kit-shop">
                {state.have.map((i) => (
                  <li key={i.key}>
                    <span className="kit-shop-name">{i.name}<small>{i.amount}</small></span>
                    <button className="ct-link" onClick={() => act(() => api.removePantry(i.key))}>Need it</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {tab === 'pantry' && <Pantry state={state} act={act} err={actErr} />}
    </div>
  );
}

function ShopList({ state, act }: { state: MarketState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  if (!state.items.length) return <p className="ct-muted">Nothing to buy for this week.</p>;
  const groups = AISLE_ORDER.map((a) => [a, state.items.filter((i) => i.aisle === a)] as const).filter(([, l]) => l.length);
  return (
    <>
      {groups.map(([aisle, list]) => (
        <div key={aisle} className="kit-aisle">
          <div className="kit-aisle-name">{AISLES[aisle].emoji} {AISLES[aisle].name}</div>
          <ul className="kit-shop">
            {list.map((i) => <ShopRow key={i.key} i={i} week={state.week} act={act} />)}
          </ul>
        </div>
      ))}
    </>
  );
}

function ShopRow({ i, week, act }: { i: ShoppingItem; week: string; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  return (
    <li className={i.checked ? 'is-checked' : ''}>
      <button className={`gym-tick ${i.checked ? 'is-on' : ''}`} aria-label={i.checked ? 'Untick' : 'Tick'} onClick={() => act(() => api.checkShopItem(week, i.key, !i.checked))}>{i.checked ? '✓' : ''}</button>
      <span className="kit-shop-name" title={i.from.length ? `For: ${i.from.join(', ')}` : undefined}>
        {i.name}{i.amount && <b>{i.amount}</b>}
        {i.from.length > 0 && <small>{i.from.join(' · ')}</small>}
      </span>
      {i.extra
        ? <button className="ct-del" aria-label="Remove" onClick={() => act(() => api.deleteShopExtra(i.extraId!))}>✕</button>
        : <button className="ct-link kit-havebtn" title="Already have it: remember it in the pantry" onClick={() => act(() => api.addPantry({ key: i.key, name: i.name, aisle: i.aisle }))}>🏠</button>}
    </li>
  );
}

function AddExtra({ week, act }: { week: string; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [name, setName] = useState('');
  return (
    <form className="ct-row kit-note" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.addShopExtra(week, name); setName(''); }); }}>
      <input className="ct-input" placeholder="Add something else: oat milk, bin bags…" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="ct-chipbtn" disabled={!name.trim()}>Add</button>
    </form>
  );
}

function Pantry({ state, act, err }: { state: MarketState; act: (fn: () => Promise<unknown>) => Promise<void>; err: string | null }) {
  const [name, setName] = useState('');
  const groups = AISLE_ORDER.map((a) => [a, state.pantry.filter((i) => i.aisle === a)] as const).filter(([, l]) => l.length);
  return (
    <div className="ct-card">
      <p className="ct-muted"><small>Things you keep in: spices, oils, rice… They stay off the shopping list until you tap “Ran out”.</small></p>
      <form className="ct-row kit-note" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.addPantry({ name }); setName(''); }); }}>
        <input className="ct-input" placeholder="I have… e.g. cumin, olive oil, basmati rice" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="ct-chipbtn" disabled={!name.trim()}>Add</button>
      </form>
      {groups.length ? groups.map(([aisle, list]) => (
        <div key={aisle} className="kit-aisle">
          <div className="kit-aisle-name">{AISLES[aisle as Aisle].emoji} {AISLES[aisle as Aisle].name}</div>
          <ul className="kit-shop">
            {list.map((p) => (
              <li key={p.key}>
                <span className="kit-shop-name">{p.name}</span>
                <button className="ct-link" onClick={() => act(() => api.removePantry(p.key))}>Ran out</button>
              </li>
            ))}
          </ul>
        </div>
      )) : <p className="ct-muted">Empty so far.</p>}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}
