import { useCallback, useEffect, useState } from 'react';
import { BUILDINGS, BUILT, SKILLS, UNLOCK_LEVEL, type BuildingId, type Profile } from '@ma/shared';
import * as api from './api';


export function useProfile() {
  const [p, setP] = useState<Profile | null>(null);
  const load = useCallback(() => api.getProfile().then(setP).catch(() => undefined), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('ma-progress', load);
    window.addEventListener('ma-bedroom', load);
    return () => { clearInterval(t); window.removeEventListener('ma-progress', load); window.removeEventListener('ma-bedroom', load); };
  }, [load]);
  return { profile: p, reload: load };
}

export function LevelButton({ profile, onClick }: { profile: Profile | null; onClick: () => void }) {
  const pct = profile ? (profile.into / profile.need) * 100 : 0;
  return (
    <button className="hud-level hud-level-btn" onClick={onClick} title={profile ? `${profile.into} / ${profile.need} XP to Lv ${profile.level + 1}` : 'Your level'}>
      ★ Lv {profile?.level ?? 1}
      <span className="hud-xp" aria-hidden><span style={{ width: `${pct}%` }} /></span>
    </button>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function ProfilePanel({ profile, onClose }: { profile: Profile | null; onClose: () => void }) {
  const [tab, setTab] = useState<'skills' | 'badges' | 'city' | 'xp' | 'claude'>('skills');
  if (!profile) return null;
  const p = profile;
  const earned = p.badges.filter((b) => b.earnedAt);
  const roadmap = (Object.keys(UNLOCK_LEVEL) as BuildingId[]).filter((id) => UNLOCK_LEVEL[id] > 1).sort((a, b) => UNLOCK_LEVEL[a] - UNLOCK_LEVEL[b]);

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className="panel panel-wide district-manifestation prof-panel" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="panel-title">
          <div className="panel-emoji">⭐</div>
          <h2>Level {p.level}</h2>
        </div>
        <div className="panel-body">
          <div className="ct-card prof-hero">
            <div className="prof-hero-row">
              <div className="prof-badge-big">Lv<strong>{p.level}</strong></div>
              <div className="prof-hero-meta">
                <div className="prof-xpbar"><span style={{ width: `${(p.into / p.need) * 100}%` }} /></div>
                <small>{p.into} / {p.need} XP to level {p.level + 1} · {p.xp.toLocaleString('en-GB')} XP in total</small>
                <div className="prof-stats">
                  <span>✨ <b>{p.sparkles.toLocaleString('en-GB')}</b> sparkles</span>
                  <span>🏅 <b>{earned.length}</b> badges</span>
                  <span>⚡ <b>+{p.today}</b> XP today</span>
                </div>
              </div>
            </div>
            <p className="prof-note">XP comes from <i>doing</i>: missions, focus, plans, reviews, routines and bedtime. Never from results. Sparkles will buy outfits and decorations when the shop opens.</p>
          </div>

          <div className="news-seg-btns notif-tabs">
            {([['skills', '🎯 Skills'], ['badges', '🏅 Badges'], ['city', '🏙️ Unlocks'], ['xp', '⚡ Recent XP'], ['claude', '✨ Claude use']] as const).map(([k, l]) => (
              <button key={k} className={`ct-chipbtn ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === 'skills' && (
            <div className="prof-skills">
              {p.skills.map((s) => {
                const meta = SKILLS[s.id];
                return (
                  <div key={s.id} className={`ct-card prof-skill ${meta.live ? '' : 'is-locked'}`}>
                    <div className="prof-skill-top">
                      <span className="prof-skill-emoji">{meta.emoji}</span>
                      <strong>{meta.name}</strong>
                      <span className="prof-skill-lv">{meta.live ? `Lv ${s.level}` : 'Soon'}</span>
                    </div>
                    {meta.live && <div className="prof-xpbar is-small"><span style={{ width: `${(s.into / s.need) * 100}%` }} /></div>}
                    <small>{meta.from}</small>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'badges' && (
            <div className="prof-badges">
              {[...p.badges].sort((a, b) => Number(!!b.earnedAt) - Number(!!a.earnedAt)).map((b) => (
                <div key={b.id} className={`prof-badge ${b.earnedAt ? 'is-earned' : ''}`} title={b.how}>
                  <span className="prof-badge-emoji">{b.earnedAt ? b.emoji : '🔒'}</span>
                  <strong>{b.name}</strong>
                  <small>{b.earnedAt ? `Earned ${when(b.earnedAt)}` : b.how}</small>
                </div>
              ))}
            </div>
          )}

          {tab === 'city' && (
            <div className="ct-card">
              <p className="ct-muted"><small>Each new building opens once it's built <b>and</b> you've reached its level.</small></p>
              <ul className="prof-roadmap">
                {roadmap.map((id) => {
                  const b = BUILDINGS[id];
                  const reached = p.level >= UNLOCK_LEVEL[id];
                  return (
                    <li key={id} className={reached ? 'is-reached' : ''}>
                      <span className="prof-road-lv">Lv {UNLOCK_LEVEL[id]}</span>
                      <span>{b.emoji} {b.name}</span>
                      <small>{reached ? (BUILT.includes(id) ? 'Open' : 'Level reached · being built') : `${UNLOCK_LEVEL[id] - p.level} level${UNLOCK_LEVEL[id] - p.level === 1 ? '' : 's'} to go`}</small>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {tab === 'claude' && <ClaudeUse />}

          {tab === 'xp' && (
            <ul className="notif-list">
              {p.recent.length ? p.recent.map((e, i) => (
                <li key={i}>
                  <span className="notif-icon">{SKILLS[e.skill].emoji}</span>
                  <div className="notif-body"><div>{e.reason}</div><small>{new Date(e.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
                  <span className="prof-plus">+{e.xp}</span>
                </li>
              )) : <p className="ct-muted">Nothing yet. Tick off a mission to earn your first XP.</p>}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}

const money = (n: number) => (n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`);

/** Every Claude call MA has made, what it cost, and the switches for the two automatic ones. */
function ClaudeUse() {
  const [u, setU] = useState<api.ClaudeUsage | null>(null);
  const load = useCallback(() => { api.getClaudeUsage().then(setU).catch(() => {}); }, []);
  useEffect(load, [load]);
  if (!u) return <p className="ct-muted">Loading…</p>;
  const toggle = async (which: 'news' | 'vis', on: boolean) => {
    if (which === 'news') await api.saveNewsSettings({ auto: on });
    else await api.saveBedroomSettings({ autoVisualise: on });
    load();
  };
  return (
    <>
      <div className="ct-card">
        <p className="ct-muted"><small>MA only uses Claude for these four things. Everything else (Gym, Garmin, routines, XP, calendar, radio) is free.</small></p>
        <ul className="prof-roadmap">
          <li><span>📺 Morning broadcast</span><small>about $0.10–0.20 each</small></li>
          <li><span>🌙 Sleep visualisation</span><small>about $0.05–0.15 each</small></li>
          <li><span>📓 Journal reflection</span><small>about $0.01–0.03 · only when you press it</small></li>
          <li><span>🏛️ Dream Life draft</span><small>about $0.10–0.30 · only when you press it</small></li>
        </ul>
        <label className="gym-toggle" style={{ display: "flex", marginTop: 8 }}><input type="checkbox" checked={u.autoNews} onChange={(e) => toggle('news', e.target.checked)} /> Make the morning broadcast automatically</label>
        <label className="gym-toggle" style={{ display: "flex", marginTop: 8 }}><input type="checkbox" checked={u.autoVisualise} onChange={(e) => toggle('vis', e.target.checked)} /> Make tonight's visualisation automatically at wind-down</label>
        <p className="ct-muted"><small>With both off, MA never uses Claude unless you press a button. Automatic ones try once; a retry after a failed recording reuses the words, so it's free.</small></p>
      </div>
      <div className="ct-card">
        <h3>This month: {money(u.total)}</h3>
        {u.byFeature.length ? (
          <ul className="prof-roadmap">
            {u.byFeature.map((f) => (
              <li key={f.feature}><span>{f.feature}</span><small>{f.calls} call{f.calls === 1 ? '' : 's'}{f.auto ? ` (${f.auto} automatic)` : ''} · {money(f.cost)}</small></li>
            ))}
          </ul>
        ) : <p className="ct-muted">No Claude calls logged yet this month.</p>}
      </div>
      {u.recent.length > 0 && (
        <ul className="notif-list">
          {u.recent.map((r, i) => (
            <li key={i}>
              <span className="notif-icon">{r.auto ? '⏰' : '👆'}</span>
              <div className="notif-body"><div>{r.feature}</div><small>{new Date(r.at.replace(' ', 'T')).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {(r.input / 1000).toFixed(1)}k in, {(r.output / 1000).toFixed(1)}k out</small></div>
              <span className="prof-plus">{money(r.cost)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
