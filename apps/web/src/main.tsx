import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowRight, Camera, Check, ChevronDown, Crosshair, Crown, DoorOpen, Eye, Flag, Gamepad2, Gauge, Globe2, Home, Info, Layers, Link2, LockKeyhole, LogOut, MapIcon, MapPin, Menu, Moon, Navigation, Plus, Radio, Radar, Settings, ShieldCheck, SlidersHorizontal, Sparkles, Sun, Target, Trophy, Users, Wifi, X, Zap } from './lib/icons';
import { API_BASE, api, type Group, type Mode, type User, fmtDistance, relativeTime } from './lib/api';
import './styles.css';

document.documentElement.dataset.theme =
  localStorage.getItem('hitman_theme') === 'light' ? 'light' : 'dark';

type Screen = 'home' | 'play' | 'review' | 'leaderboard' | 'settings';
type GroupSummary = Group & { memberCount: number; roundId: string; roundPhase: string; roundDayKey: string };
type AppProps = { user: User; onLogout: () => void };

function Avatar({ user, size = 'md' }: { user: { handle: string; avatarColor?: string }; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={`avatar avatar-${size}`} style={{ backgroundColor: user.avatarColor || '#D9382E' }}>{user.handle.slice(0, 2).toUpperCase()}</span>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={onClose}><section className="modal" onMouseDown={e => e.stopPropagation()}><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose}><X size={18}/></button></div>{children}</section></div>;
}

function App({ user, onLogout }: AppProps) {
  const [screen, setScreen] = useState<Screen>('home');
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activeGroup, setActiveGroup] = useState<GroupSummary | null>(null);
  const [modeList, setModeList] = useState<Mode[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [toast, setToast] = useState('');
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('hitman_theme') !== 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('hitman_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const refresh = async () => {
    try { const data = await api<{ groups: GroupSummary[] }>('/groups'); setGroups(data.groups); if (!activeGroup && data.groups[0]) setActiveGroup(data.groups[0]); return data.groups; }
    catch (e) { setToast((e as Error).message); }
  };
  useEffect(() => { refresh(); api<{ modes: Mode[] }>('/modes').then(d => setModeList(d.modes)).catch(() => {}); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 4200); return () => clearTimeout(t); }, [toast]);

  const navigate = (next: Screen) => setScreen(next);
  const handleCreated = async (id: string) => { const refreshed = await refresh(); const g = refreshed?.find(x => x.id === id); if (g) setActiveGroup(g); setShowCreate(false); setScreen('play'); };
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">H</span><span>HITMAN</span><span className="brand-dot" /></div>
      <div className="side-kicker">OPERATIONS</div>
      <nav>
        <button className={screen === 'home' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('home')}><Home size={17}/>Overview</button>
        <button className={screen === 'play' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('play')}><Radar size={17}/>Live operation</button>
        <button className={screen === 'review' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('review')}><Camera size={17}/>Photo review<span className="nav-count">{activeGroup ? '2' : ''}</span></button>
        <button className={screen === 'leaderboard' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('leaderboard')}><Trophy size={17}/>Leaderboard</button>
      </nav>
      <div className="sidebar-rule" />
      <div className="side-kicker">YOUR GROUPS</div>
      <div className="group-list">
        {groups.map(g => <button key={g.id} className={`group-link ${activeGroup?.id === g.id ? 'selected' : ''}`} onClick={() => { setActiveGroup(g); setScreen('play'); }}><span className="group-dot"/><span>{g.name}</span><span className="group-live">{g.roundPhase === 'active' ? 'LIVE' : ''}</span></button>)}
        <button className="group-link muted" onClick={() => setShowJoin(true)}><Plus size={14}/>Join a group</button>
      </div>
      <div className="sidebar-bottom"><button className="nav-item" onClick={() => navigate('settings')}><Settings size={17}/>Settings</button><div className="profile"><Avatar user={user} size="sm"/><div><strong>{user.handle}</strong><span>Operator</span></div><ChevronDown size={14}/></div></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="mobile-brand"><span className="brand-mark">H</span> HITMAN</div><div className="breadcrumb"><span>HQ</span><span>/</span><strong>{screen === 'home' ? 'Overview' : screen === 'play' ? 'Live operation' : screen === 'review' ? 'Photo review' : screen === 'leaderboard' ? 'Leaderboard' : 'Settings'}</strong></div><div className="top-actions"><span className="connection"><span className="pulse-dot"/>System operational</span><button className="icon-btn" aria-label={darkMode ? 'Use light mode' : 'Use dark mode'} title={darkMode ? 'Light mode' : 'Dark mode'} onClick={() => setDarkMode(value => !value)}>{darkMode ? <Sun size={17}/> : <Moon size={17}/>}</button><button className="icon-btn mobile-menu"><Menu size={18}/></button><button className="icon-btn" onClick={onLogout}><LogOut size={17}/></button></div></header>
      {screen === 'home' && <HomePage user={user} groups={groups} activeGroup={activeGroup} modeList={modeList} onCreate={() => setShowCreate(true)} onJoin={() => setShowJoin(true)} onPlay={() => { if (activeGroup) setScreen('play'); else setShowCreate(true); }} />}
      {screen === 'play' && <PlayPage user={user} group={activeGroup} onToast={setToast} onReview={() => setScreen('review')} />}
      {screen === 'review' && <ReviewPage group={activeGroup} onToast={setToast} />}
      {screen === 'leaderboard' && <LeaderboardPage group={activeGroup} />}
      {screen === 'settings' && <SettingsPage user={user} group={activeGroup} onToast={setToast} darkMode={darkMode} onToggleTheme={() => setDarkMode(value => !value)} onDeleted={async () => { setActiveGroup(null); await refresh(); setScreen('home'); }} />}
    </main>
    {showCreate && <CreateGroup modes={modeList} onClose={() => setShowCreate(false)} onCreated={handleCreated} />}
    {showJoin && <JoinGroup onClose={() => setShowJoin(false)} onJoined={async () => { setShowJoin(false); await refresh(); }} />}
    {toast && <div className="toast"><Info size={16}/>{toast}<button onClick={() => setToast('')}><X size={14}/></button></div>}
  </div>;
}

function HomePage({ user, groups, activeGroup, modeList, onCreate, onJoin, onPlay }: { user: User; groups: GroupSummary[]; activeGroup: GroupSummary | null; modeList: Mode[]; onCreate: () => void; onJoin: () => void; onPlay: () => void }) {
  const [stats, setStats] = useState<any[]>([]);
  useEffect(() => { api<{ stats: any[] }>('/stats/me').then(d => setStats(d.stats)).catch(() => {}); }, []);
  const my = stats.find(s => s.group_id === activeGroup?.id) || { points: 0, hits: 0, days_survived: 0, current_streak: 0 };
  return <div className="page fade-in"><section className="hero"><div><div className="eyebrow"><span className="eyebrow-mark">//</span> DAILY BRIEFING · 28 DEC 2026</div><h1>Stay unseen.<br/><em>Get the shot.</em></h1><p className="hero-copy">HITMAN is a live game of stealth, nerve and one perfect photo. Your group is playing in the real world. Keep your location on, watch the map and trust no one.</p><div className="hero-actions"><button className="btn btn-dark" onClick={onPlay}>Enter operation <ArrowRight size={16}/></button><button className="text-btn" onClick={onCreate}><Plus size={15}/>Create a group</button></div></div><div className="hero-art"><div className="target-ring ring-one"/><div className="target-ring ring-two"/><div className="hero-crosshair"><Crosshair size={78} strokeWidth={1.1}/></div><span className="hero-coord">53°28'51.0&quot;N<br/>2°14'33.4&quot;W</span><span className="hero-scan"/></div></section>
    <section className="section-head"><div><div className="eyebrow">YOUR OPERATIONS</div><h2>Command centre</h2></div><button className="btn btn-outline" onClick={onJoin}><Link2 size={15}/>Use invite code</button></section>
    {groups.length === 0 ? <div className="empty-state"><div className="empty-icon"><Users size={24}/></div><h3>You're not in an operation yet</h3><p>Create a group with friends or join one with an invite code to get started.</p><div><button className="btn btn-dark" onClick={onCreate}>Create a group <ArrowRight size={15}/></button><button className="btn btn-ghost" onClick={onJoin}>Join a group</button></div></div> : <div className="dashboard-grid"><article className="operation-card"><div className="card-top"><div><span className="status-label"><span className="pulse-dot"/> ACTIVE TODAY</span><h3>{activeGroup?.name || groups[0].name}</h3><p>{activeGroup?.areaName || groups[0].areaName} · {activeGroup?.memberCount || groups[0].memberCount} operators</p></div><div className="card-mode">{activeGroup?.mode?.replace('_', ' ') || 'CLASSIC'}</div></div><div className="operation-map"><div className="map-grid"/><div className="map-road road-a"/><div className="map-road road-b"/><div className="map-pin pin-a"><span/></div><div className="map-pin pin-b"><span/></div><div className="map-label label-a">SALE</div><div className="map-label label-b">TARGET ZONE</div><div className="map-radius"/><div className="map-overlay"><span>LIVE AREA</span><strong>{fmtDistance(activeGroup?.areaRadiusM || 12000)} radius</strong></div></div><div className="operation-footer"><div className="target-status"><span className="mini-target"><Target size={14}/></span><div><span>TARGET STATUS</span><strong>Location broadcasting</strong></div></div><button className="btn btn-dark btn-small" onClick={onPlay}>View operation <ArrowRight size={14}/></button></div></article><div className="side-stats"><div className="stat-card"><span>YOUR SCORE</span><strong>{my.points.toLocaleString()}</strong><small>pts <span className="up">↑ 12%</span></small></div><div className="stat-card"><span>HITS CONFIRMED</span><strong>{my.hits}</strong><small>this season</small></div><div className="stat-card"><span>BEST STREAK</span><strong>{my.best_streak || my.current_streak || 0}<sup> days</sup></strong><small>keep it going</small></div></div></div>}
    <section className="section-head compact"><div><div className="eyebrow">GAME MODES</div><h2>Choose your rules</h2></div><span className="section-note">All modes</span></section><div className="mode-row">{modeList.slice(0, 4).map((mode, i) => <div className={`mode-card ${i === 0 ? 'featured' : ''}`} key={mode.id}><div className="mode-number">0{i + 1}</div><div className="mode-icon">{i === 0 ? <Crosshair/> : i === 1 ? <ShieldCheck/> : i === 2 ? <Flag/> : <Eye/>}</div><div><span>{mode.tag}</span><h3>{mode.name}</h3><p>{mode.subtitle}</p></div><ArrowRight size={15} className="mode-arrow"/></div>)}</div>
  </div>;
}

function LiveMap({ group, location, zones }: { group: GroupSummary; location: { lat: number; lng: number; accuracy: number } | null; zones: any[] }) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!element.current) return;
    const center: [number, number] = [group.areaCenterLat || 53.4808, group.areaCenterLng || -2.2426];
    const instance = L.map(element.current).setView(center, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 19 }).addTo(instance);
    layers.current = L.layerGroup().addTo(instance);
    setTimeout(() => instance.invalidateSize(), 50);
    map.current = instance;
    return () => { instance.remove(); map.current = null; };
  }, [group.id]);
  useEffect(() => {
    if (!map.current || !layers.current) return;
    layers.current.clearLayers();
    const center: [number, number] = [group.areaCenterLat || 53.4808, group.areaCenterLng || -2.2426];
    if (group.areaPolygon && group.areaPolygon.length >= 3) L.polygon(group.areaPolygon, { color: '#d9382e', fillColor: '#d9382e', fillOpacity: .08, weight: 2 }).addTo(layers.current);
    else L.circle(center, { radius: group.areaRadiusM || 12000, color: '#d9382e', fillColor: '#d9382e', fillOpacity: .08, weight: 2 }).addTo(layers.current);
    zones.forEach(zone => {
      if (zone.kind === 'circle' && zone.centerLat != null) L.circle([zone.centerLat, zone.centerLng], { radius: zone.radiusM, color: '#8b5e45', fillColor: '#b87955', fillOpacity: .2, weight: 2 }).bindTooltip(`EXCLUDE · ${zone.label}`).addTo(layers.current!);
      if (zone.kind === 'polygon' && zone.polygon) L.polygon(zone.polygon, { color: '#8b5e45', fillColor: '#b87955', fillOpacity: .2, weight: 2 }).bindTooltip(`EXCLUDE · ${zone.label}`).addTo(layers.current!);
    });
    if (location) L.circleMarker([location.lat, location.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#52745c', fillOpacity: 1 }).bindTooltip('YOU').addTo(layers.current);
  }, [group, location, zones]);
  return <div className="field-map osm-live-map"><div ref={element} className="osm-map-canvas"/><div className="map-bottom"><span><span className="legend-dot target-dot"/>Play area</span><span><span className="legend-dot hunter-dot"/>Exclusion zones</span><span><span className="legend-dot you-dot"/>You</span></div></div>;
}

function PlayPage({ user, group, onToast, onReview }: { user: User; group: GroupSummary | null; onToast: (s: string) => void; onReview: () => void }) {
  const [round, setRound] = useState<any>(null); const [location, setLocation] = useState<{lat:number;lng:number;accuracy:number}|null>(null); const [connected, setConnected] = useState(false); const [showShot, setShowShot] = useState(false); const [showCatch, setShowCatch] = useState(false);
  const load = async () => { if (!group) return; try { setRound(await api(`/groups/${group.id}/round`)); } catch (e) { onToast((e as Error).message); } };
  useEffect(() => { load(); if (!group) return; let timer: number; const send = (pos: GeolocationPosition) => { const p={lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy}; setLocation(p); api(`/groups/${group.id}/location`, {method:'POST', body:JSON.stringify(p)}).catch(()=>{}); }; if (navigator.geolocation) { navigator.geolocation.watchPosition(send, () => {}, { enableHighAccuracy:true, maximumAge:5000 }); timer=window.setInterval(load, 20000); } return () => clearInterval(timer); }, [group?.id]);
  useEffect(() => { if (!group) return; const token=localStorage.getItem('hitman_token'); const base=(import.meta.env.VITE_API_URL || window.location.origin).replace(/^http/, 'ws'); const ws=new WebSocket(`${base}/api/groups/${group.id}/live${token ? `?token=${token}` : ''}`); ws.onopen=()=>setConnected(true); ws.onclose=()=>setConnected(false); return()=>ws.close(); }, [group?.id]);
  if (!group) return <div className="page empty-state"><div className="empty-icon"><Radar/></div><h3>No active group</h3><p>Create or join a group from the overview to enter an operation.</p></div>;
  const mine = round?.myAssignment; const isTarget = round?.isTarget; const activeHunters = round?.round?.assignments?.filter((a:any)=>a.team==='hitman'||a.team==='terrorist'||a.team==='interceptor') || [];
  return <div className="page play-page fade-in"><div className="play-head"><div><div className="eyebrow"><span className="pulse-dot"/> LIVE OPERATION · {group.areaName.toUpperCase()}</div><h1>{group.name}</h1><p>{round?.round?.mode?.toUpperCase() || group.mode.toUpperCase()} / DAY ONE</p></div><div className="play-head-actions"><span className="live-pill"><span className="pulse-dot"/>{connected ? 'LIVE' : 'CONNECTING'}</span><button className="btn btn-outline" onClick={onReview}><Camera size={15}/> Photo review</button></div></div><div className="play-grid"><section className="live-map-panel"><div className="panel-head"><div><span className="panel-kicker"><Radio size={13}/> LIVE POSITION FEED</span><h2>Field map</h2></div><div className="map-source">OpenStreetMap</div></div><LiveMap group={group} location={location} zones={round?.zones || []} /><div className="map-foot"><span><Wifi size={14}/> GPS accuracy {location ? `${Math.round(location.accuracy)}m` : 'waiting for fix'}</span><span>Updates every {group.locationIntervalS}s <span className="up">●</span></span></div></section><aside className="intel-panel"><div className="intel-card role-card"><div className="role-top"><span className={`role-icon ${isTarget?'red':''}`}>{isTarget?<Target size={22}/>:<Crosshair size={22}/>}</span><div><span className="panel-kicker">YOUR ROLE</span><h3>{isTarget ? 'TARGET' : (mine?.team || 'HITMAN').replace('_',' ').toUpperCase()}</h3></div></div><p>{isTarget ? 'Stay alert. Other operators are looking for a clean shot. Your location is visible.' : 'Get within 100m. Frame the target. Circle them before you submit.'}</p><div className="role-meter"><span>MISSION STATUS</span><strong>{mine?.status === 'caught' ? 'CAUGHT' : isTarget ? 'STAY ALIVE' : 'HUNTING'}</strong></div></div><div className="intel-card target-card"><div className="card-line"><span className="panel-kicker">{isTarget ? 'INCOMING OPERATORS' : 'TARGET SIGNAL'}</span><span className="signal-bars"><i/><i/><i/><i/></span></div><div className="target-person"><div className="target-avatar"><Target size={20}/></div><div><strong>{isTarget ? 'Your signal is active' : 'Target is moving'}</strong><span><span className="live-dot"/> Last update {round?.serverTime ? 'just now' : 'waiting'}</span></div></div><div className="distance-row"><span>ESTIMATED DISTANCE</span><strong>{location && round?.group ? '—' : '—'}</strong></div></div><div className="intel-card objective-card"><div className="card-line"><span className="panel-kicker">TODAY'S OBJECTIVE</span><span className="objective-count">{round?.submissions?.filter((s:any)=>s.hitmanId===user.id && s.status==='approved').length || 0}/1</span></div><h3>{isTarget ? 'Avoid being photographed' : 'Photograph the target'}</h3><p>{isTarget ? 'You verify photos after the operation closes.' : 'Your photo must be within the GPS verification radius.'}</p>{!isTarget && <button className="btn btn-red full" onClick={()=>setShowShot(true)}><Camera size={16}/> Capture a shot</button>}{isTarget && <button className="btn btn-outline full" onClick={onReview}><Eye size={16}/> Review photos</button>}</div>{!isTarget && <button className="catch-link" onClick={()=>setShowCatch(true)}><Zap size={15}/> Mark an operator caught <ArrowRight size={14}/></button>}</aside></div>{showShot && <ShotModal group={group} round={round} location={location} onClose={()=>setShowShot(false)} onDone={()=>{setShowShot(false);load();onToast('Photo submitted for target verification');}} onError={onToast}/>} {showCatch && <CatchModal round={round} onClose={()=>setShowCatch(false)} onDone={()=>{setShowCatch(false);load();onToast('Operator marked as caught');}} onError={onToast}/>}</div>;
}

function ShotModal({ group, round, location, onClose, onDone, onError }: any) { const [file,setFile]=useState<File|null>(null); const [preview,setPreview]=useState(''); const [busy,setBusy]=useState(false); const [circle,setCircle]=useState({x:.5,y:.5,r:.18}); const submit=async()=>{if(!file||!location)return onError('Take a photo and allow GPS first'); setBusy(true); const reader=new FileReader(); reader.onload=async()=>{try{await api(`/rounds/${round.round.id}/submissions`,{method:'POST',body:JSON.stringify({photoBase64:reader.result,circle,...location})});onDone()}catch(e){onError((e as Error).message)}finally{setBusy(false)}};reader.readAsDataURL(file)}; return <Modal title="Submit a hit" onClose={onClose}><p className="modal-note">Circle the target in your photo. GPS verifies that you were within 100m at capture.</p><label className="photo-drop">{preview?<img src={preview}/>:<><Camera size={27}/><strong>Choose a photo</strong><span>JPEG, PNG or WebP · max 5MB</span></>}<input type="file" accept="image/*" capture="environment" onChange={e=>{const f=e.target.files?.[0];if(f){setFile(f);setPreview(URL.createObjectURL(f))}}}/></label>{preview&&<div className="circle-hint">Your circled area is sent with the photo <span className="circled-demo"/></div>}<button className="btn btn-red full" disabled={busy||!file} onClick={submit}>{busy?'Submitting…':'Submit for verification'} <ArrowRight size={15}/></button></Modal> }
function CatchModal({round,onClose,onDone,onError}:any){const [id,setId]=useState('');const hunters=round?.round?.assignments?.filter((a:any)=>['hitman','terrorist','interceptor'].includes(a.team)&&a.status==='active')||[];return <Modal title="Mark an operator caught" onClose={onClose}><p className="modal-note">Only mark someone when you are physically within catch range. GPS is checked server-side.</p><select className="field" value={id} onChange={e=>setId(e.target.value)}><option value="">Select operator…</option>{hunters.map((h:any)=><option key={h.userId} value={h.userId}>{h.handle}</option>)}</select><button className="btn btn-dark full" disabled={!id} onClick={async()=>{try{await api(`/rounds/${round.round.id}/catches`,{method:'POST',body:JSON.stringify({hitmanId:id})});onDone()}catch(e){onError((e as Error).message)}}}>Confirm catch <Zap size={15}/></button></Modal>}

function ReviewPage({ group, onToast }: { group: GroupSummary | null; onToast: (s:string)=>void }) { const [queue,setQueue]=useState<any>(null); const [selected,setSelected]=useState<any>(null); const load=()=>{ if(group) void api(`/rounds/${group.roundId}/review-queue`).then(setQueue).catch(e=>onToast(e.message)); }; useEffect(()=>{load()},[group?.id]); if(!group)return <div className="page empty-state"><h3>No group selected</h3></div>; return <div className="page fade-in"><div className="page-title"><div><div className="eyebrow">END OF DAY REVIEW</div><h1>Photo review</h1><p>Confirm whether the operator is in each photo. Your verdict is final.</p></div><div className="review-deadline"><span className="panel-kicker">REVIEW WINDOW</span><strong>{queue?.canVerdict?'OPEN':'LOCKED'}</strong><span>{queue?.reviewAt ? new Date(queue.reviewAt).toLocaleString() : '—'}</span></div></div><div className="review-layout"><section><div className="review-summary"><div><span>SUBMISSIONS</span><strong>{queue?.submissions?.length||0}</strong></div><div><span>APPROVED</span><strong className="green">{queue?.submissions?.filter((s:any)=>s.status==='approved').length||0}</strong></div><div><span>GPS VERIFIED</span><strong>{queue?.submissions?.filter((s:any)=>s.gpsWithinRadius).length||0}</strong></div></div><div className="submission-list">{queue?.submissions?.length ? queue.submissions.map((s:any)=><button className={`submission-row ${selected?.id===s.id?'selected':''}`} key={s.id} onClick={()=>setSelected(s)}><div className="thumb"><img src={`${API_BASE}/api${s.photoUrl}`} /></div><div className="submission-info"><strong>{s.hitmanHandle}</strong><span>Submitted {relativeTime(s.createdAt)}</span></div><span className={`gps-badge ${s.gpsWithinRadius?'ok':''}`}><MapPin size={12}/>{fmtDistance(s.distanceM)}</span><span className={`status-badge ${s.status}`}>{s.status}</span><ArrowRight size={15}/></button>) : <div className="empty-state compact-empty"><Camera size={22}/><h3>No photos to review</h3><p>Approved submissions will appear here at the end of the day.</p></div>}</div></section><aside className="review-side">{selected?<VerdictCard submission={selected} canVerdict={queue?.canVerdict} onDone={()=>{setSelected(null);load();onToast('Verdict recorded')}} onError={onToast}/>:<div className="review-placeholder"><Eye size={27}/><h3>Select a submission</h3><p>Choose a photo from the queue to inspect the circled target and record your verdict.</p></div>}</aside></div></div> }
function VerdictCard({submission,canVerdict,onDone,onError}:any){const [busy,setBusy]=useState(false);const verdict=async(approved:boolean)=>{setBusy(true);try{await api(`/submissions/${submission.id}/verdict`,{method:'POST',body:JSON.stringify({approved})});onDone()}catch(e){onError((e as Error).message)}finally{setBusy(false)}};return <div className="verdict-card"><div className="verdict-photo"><img src={`${import.meta.env.VITE_API_URL||''}/api${submission.photoUrl}`}/><span className="photo-circle" style={{left:`${submission.circle.x*100}%`,top:`${submission.circle.y*100}%`,width:`${submission.circle.r*100}%`,height:`${submission.circle.r*100}%`}}/></div><div className="verdict-meta"><div><span className="panel-kicker">SUBMITTED BY</span><strong>{submission.hitmanHandle}</strong></div><div><span className="panel-kicker">GPS CHECK</span><strong className="green"><Check size={14}/> {fmtDistance(submission.distanceM)} · verified</strong></div></div>{submission.status==='pending'&&canVerdict?<div className="verdict-actions"><button className="btn btn-dark full" disabled={busy} onClick={()=>verdict(true)}><Check size={16}/> Confirm — it's me</button><button className="btn btn-ghost full" disabled={busy} onClick={()=>verdict(false)}><X size={16}/> Reject photo</button></div>:<div className={`verdict-final ${submission.status}`}><Check size={15}/> Photo {submission.status}</div>}</div>}
function LeaderboardPage({group}: {group: GroupSummary|null}) {const [rows,setRows]=useState<any[]>([]);useEffect(()=>{if(group)api<{leaderboard:any[]}>(`/groups/${group.id}/leaderboard`).then(d=>setRows(d.leaderboard)).catch(()=>{})},[group?.id]);return <div className="page fade-in"><div className="page-title"><div><div className="eyebrow">THE HALL OF FAME</div><h1>Leaderboard</h1><p>Points are earned by surviving, hunting cleanly and making catches.</p></div><div className="season-pill"><Trophy size={16}/> SEASON 01</div></div><div className="leaderboard"><div className="leader-head"><span>RANK</span><span>OPERATOR</span><span>HITS</span><span>SURVIVED</span><span>CAUGHT</span><span>SCORE</span></div>{rows.length?rows.map((r,i)=><div className={`leader-row ${i===0?'top-rank':''}`} key={r.userId}><strong className="rank">{String(i+1).padStart(2,'0')}</strong><div className="leader-person"><Avatar user={r}/><div><strong>{r.handle}</strong><span>{i===0?'TOP OPERATOR':r.currentStreak?`${r.currentStreak} day streak`:'OPERATOR'}</span></div></div><strong>{r.hits}</strong><strong>{r.daysSurvived}</strong><strong>{r.timesCaught}</strong><strong className="score">{r.points.toLocaleString()} <small>pts</small></strong></div>):<div className="empty-state compact-empty"><Trophy size={22}/><h3>No scores yet</h3><p>Play your first operation to claim the top spot.</p></div>}</div></div>}
function MapEditor({
  center,
  radiusM,
  polygon,
  mode,
  onCenterChange,
  onRadiusChange,
  onPolygonChange,
}: {
  center: [number, number];
  radiusM: number;
  polygon: Array<[number, number]>;
  mode: 'circle' | 'polygon';
  onCenterChange: (center: [number, number]) => void;
  onRadiusChange: (radius: number) => void;
  onPolygonChange: (polygon: Array<[number, number]>) => void;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const centerChange = useRef(onCenterChange);
  const polygonChange = useRef(onPolygonChange);
  centerChange.current = onCenterChange;
  polygonChange.current = onPolygonChange;

  useEffect(() => {
    if (!element.current || map.current) return;
    const instance = L.map(element.current, { zoomControl: true }).setView(center, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(instance);
    layers.current = L.layerGroup().addTo(instance);
    instance.on('click', (event) => {
      if (mode === 'circle') centerChange.current([event.latlng.lat, event.latlng.lng]);
      else polygonChange.current([...polygon, [event.latlng.lat, event.latlng.lng]]);
    });
    map.current = instance;
    setTimeout(() => instance.invalidateSize(), 50);
    return () => { instance.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!map.current || !layers.current) return;
    layers.current.clearLayers();
    if (mode === 'circle') {
      L.circle(center, { radius: radiusM, color: '#d9382e', fillColor: '#d9382e', fillOpacity: 0.15, weight: 2 }).addTo(layers.current);
      L.circleMarker(center, { radius: 6, color: '#fff', weight: 2, fillColor: '#d9382e', fillOpacity: 1 }).addTo(layers.current);
      map.current.setView(center, Math.max(8, Math.min(16, 15 - Math.log10(Math.max(radiusM, 500) / 500))));
    } else if (polygon.length >= 3) {
      L.polygon(polygon, { color: '#d9382e', fillColor: '#d9382e', fillOpacity: 0.15, weight: 2 }).addTo(layers.current);
    }
  }, [center, radiusM, polygon, mode]);

  return <div className="map-editor"><div ref={element} className="map-editor-canvas"/><div className="map-editor-help">{mode === 'circle' ? 'Tap the map to move the center point.' : `Tap the map to add points (${polygon.length} selected).`}</div></div>;
}

function ZoneManager({ groupId, onToast }: { groupId: string; onToast: (message: string) => void }) {
  const [zones, setZones] = useState<any[]>([]);
  const [kind, setKind] = useState<'circle' | 'polygon'>('circle');
  const [label, setLabel] = useState('School exclusion');
  const [center, setCenter] = useState<[number, number]>([53.4808, -2.2426]);
  const [radius, setRadius] = useState(250);
  const [polygon, setPolygon] = useState<Array<[number, number]>>([]);
  const [busy, setBusy] = useState(false);
  const load = async () => { try { const data = await api<{ zones: any[] }>(`/groups/${groupId}`); setZones(data.zones); } catch (e) { onToast((e as Error).message); } };
  useEffect(() => { load(); }, [groupId]);
  const addZone = async () => {
    if (!label.trim() || (kind === 'polygon' && polygon.length < 3)) return;
    setBusy(true);
    try {
      const body = kind === 'circle'
        ? { kind, label: label.trim(), centerLat: center[0], centerLng: center[1], radiusM: radius }
        : { kind, label: label.trim(), polygon };
      await api(`/groups/${groupId}/zones`, { method: 'POST', body: JSON.stringify(body) });
      setPolygon([]); setLabel(''); await load(); onToast('Exclusion zone added');
    } catch (e) { onToast((e as Error).message); } finally { setBusy(false); }
  };
  return <section className="settings-section zone-manager">
    <div className="setting-title"><div className="setting-icon"><MapPin size={20}/></div><div><h2>Exclusion zones</h2><p>Block schools, private property or unsafe areas.</p></div></div>
    <div className="zone-list">{zones.length ? zones.map(zone => <div className="zone-row" key={zone.id}><div><strong>{zone.label}</strong><span>{zone.kind === 'circle' ? `Circle · ${Math.round(zone.radiusM)}m` : 'Polygon'}</span></div><button className="btn btn-outline btn-small" onClick={async () => { await api(`/groups/${groupId}/zones/${zone.id}`, { method: 'DELETE' }); await load(); onToast('Exclusion zone removed'); }}><X size={14}/> Remove</button></div>) : <p className="hint">No exclusion zones yet.</p>}</div>
    <div className="zone-form"><div className="segmented"><button className={kind === 'circle' ? 'selected' : ''} onClick={() => setKind('circle')}>Circle</button><button className={kind === 'polygon' ? 'selected' : ''} onClick={() => setKind('polygon')}>Polygon</button></div><label className="field-label">ZONE NAME<input className="field" value={label} onChange={event => setLabel(event.target.value)} placeholder="e.g. School"/></label>{kind === 'circle' && <label className="field-label">RADIUS IN METRES<input className="field" type="number" min="20" max="5000" value={radius} onChange={event => setRadius(Number(event.target.value))}/></label>}<MapEditor center={center} radiusM={radius} polygon={polygon} mode={kind} onCenterChange={setCenter} onRadiusChange={setRadius} onPolygonChange={setPolygon}/>{kind === 'polygon' && <button className="btn btn-outline" onClick={() => setPolygon([])}>Clear polygon</button>}<button className="btn btn-red full" disabled={busy || !label.trim() || (kind === 'polygon' && polygon.length < 3)} onClick={addZone}>{busy ? 'Adding…' : 'Add exclusion zone'} <Plus size={15}/></button></div>
  </section>;
}

function SettingsPage({ user, group, onToast, darkMode, onToggleTheme, onDeleted }: any) {
  const [copied, setCopied] = useState(false);
  const [inviteCode, setInviteCode] = useState(group?.inviteCode || '');
  const [details, setDetails] = useState<any>(null);
  const [areaMode, setAreaMode] = useState<'circle' | 'polygon'>('circle');
  const [areaCenter, setAreaCenter] = useState<[number, number]>([53.4808, -2.2426]);
  const [areaRadius, setAreaRadius] = useState(5000);
  const [areaPolygon, setAreaPolygon] = useState<Array<[number, number]>>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { let cancelled = false; if (!group?.id) return; api<{ group: any }>(`/groups/${group.id}`).then(data => { if (cancelled) return; setDetails(data.group); setInviteCode(data.group.inviteCode || ''); setAreaCenter([data.group.areaCenterLat, data.group.areaCenterLng]); setAreaRadius(data.group.areaRadiusM); if (data.group.areaPolygon) { setAreaMode('polygon'); setAreaPolygon(data.group.areaPolygon); } }).catch(() => {}); return () => { cancelled = true; }; }, [group?.id]);
  if (!group) return <div className="page fade-in"><div className="empty-state"><h3>Select an operation first</h3><p>Choose an operation from the left, or create your first operation.</p></div></div>;
  const saveArea = async () => { setSaving(true); try { await api(`/groups/${group.id}`, { method: 'PATCH', body: JSON.stringify({ areaName: areaMode === 'polygon' ? 'Custom zone' : 'Custom radius', areaCenterLat: areaCenter[0], areaCenterLng: areaCenter[1], areaRadiusM: areaRadius, areaPolygon: areaMode === 'polygon' ? areaPolygon : null }) }); onToast('Play area saved'); } catch (e) { onToast((e as Error).message); } finally { setSaving(false); } };
  const deleteGroup = async () => { if (!window.confirm(`Delete “${group.name}” and all of its rounds, scores and zones?`)) return; try { await api(`/groups/${group.id}`, { method: 'DELETE' }); onDeleted(); } catch (e) { onToast((e as Error).message); } };
  return <div className="page fade-in"><div className="page-title"><div><div className="eyebrow">CONTROL ROOM</div><h1>Manage operation</h1><p>Everything your group needs is configured here.</p></div></div><div className="settings-grid"><section className="settings-section"><div className="setting-title"><Avatar user={user} size="lg"/><div><h2>{user.handle}</h2><p>Operator account</p></div></div><label className="field-label">CALLSIGN<input className="field" defaultValue={user.handle}/></label><label className="field-label">EMAIL<input className="field" placeholder="Private account email"/></label><button className="btn btn-dark" onClick={() => onToast('Profile settings saved')}>Save profile <Check size={15}/></button></section><section className="settings-section"><div className="setting-title"><div className="setting-icon"><Link2 size={20}/></div><div><h2>Invite operators</h2><p>Share this code with your friends.</p></div></div><div className="invite-box"><strong>{inviteCode || 'Loading…'}</strong><button className="btn btn-outline" disabled={!inviteCode} onClick={async () => { await navigator.clipboard?.writeText(inviteCode); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>{copied ? <Check size={15}/> : <Link2 size={15}/>} {copied ? 'Copied' : 'Copy code'}</button></div><p className="hint">Friends enter this code under “Join a group”.</p></section></div>{group.role === 'owner' && <><section className="settings-section area-manager"><div className="setting-title"><div className="setting-icon"><MapIcon size={20}/></div><div><h2>Maximum play area</h2><p>Choose a circle around a point or draw a polygon on the map.</p></div></div><div className="segmented"><button className={areaMode === 'circle' ? 'selected' : ''} onClick={() => setAreaMode('circle')}>Point + radius</button><button className={areaMode === 'polygon' ? 'selected' : ''} onClick={() => setAreaMode('polygon')}>Polygon</button></div>{areaMode === 'circle' && <label className="field-label">RADIUS IN METRES<input className="field" type="number" min="500" max="2000000" value={areaRadius} onChange={event => setAreaRadius(Number(event.target.value))}/></label>}<MapEditor center={areaCenter} radiusM={areaRadius} polygon={areaPolygon} mode={areaMode} onCenterChange={setAreaCenter} onRadiusChange={setAreaRadius} onPolygonChange={setAreaPolygon}/>{areaMode === 'polygon' && <button className="btn btn-outline" onClick={() => setAreaPolygon([])}>Clear polygon</button>}<button className="btn btn-red" disabled={saving || (areaMode === 'polygon' && areaPolygon.length < 3)} onClick={saveArea}>{saving ? 'Saving…' : 'Save play area'} <Check size={15}/></button></section><ZoneManager groupId={group.id} onToast={onToast}/><section className="settings-section danger-section"><div><h2>Danger zone</h2><p>Deleting an operation removes its members, rounds, scores and exclusion zones.</p></div><button className="btn btn-outline danger-button" onClick={deleteGroup}><X size={15}/> Delete operation</button></section></>}<section className="settings-section"><div className="setting-title"><div className="setting-icon"><SlidersHorizontal size={20}/></div><div><h2>Appearance & safety</h2><p>Personal display and location controls</p></div></div><div className="toggle-row" role="button" tabIndex={0} onClick={onToggleTheme}><div><strong>Dark mode</strong><span>Reduce glare in low-light operations</span></div><div className={`toggle ${darkMode ? 'on' : ''}`}><span/></div></div></section></div>;
}

function CreateGroup({ modes, onClose, onCreated }: { modes: Mode[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('Friday Ops');
  const [mode, setMode] = useState('classic');
  const [scope, setScope] = useState('custom');
  const [center, setCenter] = useState<[number, number]>([53.4808, -2.2426]);
  const [radius, setRadius] = useState(5000);
  const [shape, setShape] = useState<'circle' | 'polygon'>('circle');
  const [polygon, setPolygon] = useState<Array<[number, number]>>([]);
  const [busy, setBusy] = useState(false);
  const useScope = (value: string) => {
    setScope(value);
    setShape('circle'); setPolygon([]);
    if (value === 'england') { setCenter([52.3555, -1.1743]); setRadius(350000); }
    else if (value === 'any') { setCenter([54.5, -2.5]); setRadius(1500000); }
    else if (value === 'country') { navigator.geolocation?.getCurrentPosition(position => setCenter([position.coords.latitude, position.coords.longitude])); setRadius(500000); }
  };
  const create = async () => { setBusy(true); try { const payload: any = { name, mode, areaName: scope === 'england' ? 'England' : scope === 'country' ? 'My country' : scope === 'any' ? 'Anywhere' : 'Custom zone', areaCenterLat: center[0], areaCenterLng: center[1], areaRadiusM: radius, areaPolygon: shape === 'polygon' ? polygon : undefined }; const data = await api<{ id: string }>('/groups', { method: 'POST', body: JSON.stringify(payload) }); onCreated(data.id); } catch (e) { alert((e as Error).message); } finally { setBusy(false); } };
  return <Modal title="Create an operation" onClose={onClose}><p className="modal-note">Set the rules once. Then share the invite code with your crew.</p><label className="field-label">GROUP NAME<input className="field" value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Friday Ops"/></label><label className="field-label">GAME MODE<select className="field" value={mode} onChange={event => setMode(event.target.value)}>{modes.map(item => <option value={item.id} key={item.id}>{item.name} — {item.subtitle}</option>)}</select></label><label className="field-label">MAXIMUM PLAY AREA<select className="field" value={scope} onChange={event => useScope(event.target.value)}><option value="any">Anywhere</option><option value="england">England</option><option value="country">My current country</option><option value="custom">Custom zone</option></select></label>{scope === 'custom' && <><div className="segmented"><button className={shape === 'circle' ? 'selected' : ''} onClick={() => setShape('circle')}>Point + radius</button><button className={shape === 'polygon' ? 'selected' : ''} onClick={() => setShape('polygon')}>Polygon</button></div>{shape === 'circle' && <label className="field-label">RADIUS IN METRES<input className="field" type="number" min="500" max="2000000" value={radius} onChange={event => setRadius(Number(event.target.value))}/></label>}<MapEditor center={center} radiusM={radius} polygon={polygon} mode={shape} onCenterChange={setCenter} onRadiusChange={setRadius} onPolygonChange={setPolygon}/>{shape === 'polygon' && <button className="btn btn-outline" onClick={() => setPolygon([])}>Clear polygon</button>}</>}{scope !== 'custom' && <p className="hint">{scope === 'any' ? 'Players can participate anywhere.' : scope === 'england' ? 'England is covered with a broad operational area.' : 'We use your current GPS position as the country centre.'}</p>}<div className="safety-note"><ShieldCheck size={16}/><span>Excluded zones can be added and managed after the operation is created.</span></div><button className="btn btn-red full" disabled={busy || (shape === 'polygon' && polygon.length < 3)} onClick={create}>{busy ? 'Creating…' : 'Create operation'} <ArrowRight size={15}/></button></Modal>}

function JoinGroup({onClose,onJoined}:{onClose:()=>void;onJoined:()=>void}){const [code,setCode]=useState('');const [busy,setBusy]=useState(false);return <Modal title="Join an operation" onClose={onClose}><p className="modal-note">Enter the invite code from your operation lead.</p><label className="field-label">INVITE CODE<input className="field code-field" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={6}/></label><button className="btn btn-dark full" disabled={busy||code.length<4} onClick={async()=>{setBusy(true);try{await api('/groups/join',{method:'POST',body:JSON.stringify({inviteCode:code})});onJoined()}catch(e){alert((e as Error).message)}finally{setBusy(false)}}}>{busy?'Joining…':'Join group'} <ArrowRight size={15}/></button></Modal>}

function Auth({onLogin}:{onLogin:(user:User)=>void}){const [register,setRegister]=useState(false);const [handle,setHandle]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');return <div className="auth-shell"><div className="auth-visual"><div className="brand"><span className="brand-mark">H</span><span>HITMAN</span><span className="brand-dot"/></div><div className="auth-art"><div className="auth-cross"><Crosshair size={130}/></div><span className="auth-coordinate">53°28'51.0&quot;N<br/>2°14'33.4&quot;W</span><div className="auth-rule rule-top"/><div className="auth-rule rule-bottom"/></div><div className="auth-quote"><span>“</span><p>The best shot is the one<br/><em>they never see coming.</em></p><small>— OPERATOR FIELD MANUAL, 01</small></div></div><div className="auth-form"><div className="auth-form-inner"><div className="mobile-brand"><span className="brand-mark">H</span> HITMAN</div><div className="eyebrow">{register?'NEW OPERATOR':'WELCOME BACK'}</div><h1>{register?'Build your crew.':'Ready for the hunt?'}</h1><p className="auth-intro">{register?'Create an account and start your first operation.':'Sign in to view your live operations and get back in the field.'}</p>{error&&<div className="error-box">{error}</div>}{register&&<label className="field-label">CALLSIGN<input className="field" value={handle} onChange={e=>setHandle(e.target.value)} placeholder="e.g. Alex"/></label>}<label className="field-label">EMAIL<input className="field" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label><label className="field-label">PASSWORD<input className="field" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••"/></label><button className="btn btn-red full auth-btn" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const d=await api<{user:User;token:string}>(register?'/auth/register':'/auth/login',{method:'POST',body:JSON.stringify(register?{handle,email,password}:{email,password})});localStorage.setItem('hitman_token',d.token);onLogin(d.user)}catch(e){setError((e as Error).message)}finally{setBusy(false)}}}>{busy?'Working…':register?'Create account':'Sign in'} <ArrowRight size={16}/></button><div className="auth-switch">{register?'Already an operator?':'New to HITMAN?'} <button onClick={()=>setRegister(!register)}>{register?'Sign in':'Create an account'}</button></div><div className="auth-foot"><ShieldCheck size={14}/> Location data is only shared with your current operation.</div></div></div></div>}

function Root(){const [user,setUser]=useState<User|null>(null);const [loading,setLoading]=useState(true);useEffect(()=>{api<{user:User}>('/auth/me').then(d=>setUser(d.user)).catch(()=>{}).finally(()=>setLoading(false))},[]);if(loading)return <div className="loading-screen"><span className="brand-mark">H</span><span className="loading-line"/></div>;if(!user)return <Auth onLogin={setUser}/>;return <App user={user} onLogout={async()=>{await api('/auth/logout',{method:'POST'}).catch(()=>{});localStorage.removeItem('hitman_token');setUser(null)}}/>}
createRoot(document.getElementById('root')!).render(<Root/>);
