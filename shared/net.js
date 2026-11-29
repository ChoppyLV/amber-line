// Shared networking for every game in this repo: transports (PeerJS/WebRTC + Metered TURN, or the
// self-hosted WebSocket relay in server/server.js), host/client lobby, reconnect, autosave/resume.
// Not a module: each game's build inlines this file into its main <script> (placeholder /*__NET__*/),
// so it shares globals with the game code.
//
// The build defines, from games.json:   const NET_CFG = { prefix, storage, sandboxNoSave };
//   prefix  - room id prefix, e.g. 'amberline-v1-' (the server only accepts prefixes listed in games.json)
//   storage - localStorage key prefix: <storage>-name, <storage>-token-<CODE>, <storage>-host
//   sandboxNoSave - don't autosave / warn on unload in the ?sandbox game (NET.code === 'TEST')
// The game must define: $ (getElementById), Engine (newGame/addPlayer/act/view/start), render().
// It may read/write: NET, G (host: full state), V (the view being rendered).
// Page elements used: #toast #name #joinCode #btnCreate #btnJoin #joinStatus #btnStart #btnCopy #resumeWrap #btnResume
//   and #landing #lobby #game (show()).
const PREFIX = NET_CFG.prefix;
const PEER_OPTS = (()=>{ const m=location.search.match(/peerhost=([\w.-]+):(\d+)/); return m ? {host:m[1],port:+m[2],path:'/',secure:false} : {}; })();
// Relay (TURN) for networks that block direct connections (Metered, workspace "choppy").
async function getIce(){ return ICE; }
const TURN_USER = '833765800c9dcffa21b3f3b6', TURN_PASS = 'Chw2GuF37gcCIcAs';
const ICE = { iceServers: [
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'turn:global.relay.metered.ca:80', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turn:global.relay.metered.ca:443', username: TURN_USER, credential: TURN_PASS },
  { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: TURN_USER, credential: TURN_PASS },
], ...(/[?&]relay\b/.test(location.search) ? { iceTransportPolicy: 'relay' } : {}) };
const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch(e){} }, del(k){ try { localStorage.removeItem(k); } catch(e){} } };


// ---------------- TRANSPORT ----------------
// Two interchangeable transports with the same small PeerJS-like API:
//  * 'peer' (default, e.g. on GitHub Pages): PeerJS public broker + WebRTC + Metered TURN.
//  * 'ws'   (self-hosted, server/server.js): every message goes through our own WebSocket relay
//           on the same server that serves the page. No third-party services, no WebRTC, works
//           behind any NAT and where PeerJS/Metered are blocked.
// server/server.js injects window.AMBER_TRANSPORT='ws'. Override with ?transport=ws|peer.
const TRANSPORT = (location.search.match(/[?&]transport=(ws|peer)\b/)||[])[1] || window.AMBER_TRANSPORT || 'peer';
function Emitter(){ const h={}; return { on(ev,fn){ (h[ev]=h[ev]||[]).push(fn); return this; }, emit(ev,...a){ (h[ev]||[]).slice().forEach(fn=>{ try{ fn(...a); }catch(e){ console.error(e); } }); } }; }
function wsUrl(){ return (location.protocol==='https:'?'wss://':'ws://') + location.host + '/ws'; }
// Host side: one WebSocket registers the room; each joined player is a virtual connection.
function WsPeer(id){
  const self = Object.assign(Emitter(), { id, destroyed:false, conns:new Map(), ws:null });
  function hostConn(cid){
    const c = Object.assign(Emitter(), { open:true, peer:cid,
      send(data){ if(self.ws && self.ws.readyState===1) self.ws.send(JSON.stringify({op:'msg', to:cid, data})); },
      close(){ if(!c.open) return; c.open=false; if(self.ws && self.ws.readyState===1) self.ws.send(JSON.stringify({op:'kick', id:cid})); c.emit('close'); } });
    return c;
  }
  function dropAll(){ for(const c of self.conns.values()){ if(c.open){ c.open=false; c.emit('close'); } } self.conns.clear(); }
  function openSocket(){
    let opened=false;
    const ws = new WebSocket(wsUrl()); self.ws = ws;
    ws.onopen = ()=>{ if(id) ws.send(JSON.stringify({op:'host', room:id})); else { opened=true; self.emit('open', null); } };
    ws.onmessage = ev=>{
      let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
      if(m.op==='hosted'){ opened=true; self.emit('open', id); }
      else if(m.op==='error' && m.code==='taken'){ self.emit('error', {type:'unavailable-id'}); }
      else if(m.op==='peer-open'){ const c=hostConn(m.id); self.conns.set(m.id,c); self.emit('connection', c); setTimeout(()=>c.emit('open'),0); }
      else if(m.op==='peer-close'){ const c=self.conns.get(m.id); if(c){ self.conns.delete(m.id); if(c.open){ c.open=false; c.emit('close'); } } }
      else if(m.op==='msg'){ const c=self.conns.get(m.from); if(c) c.emit('data', m.data); }
    };
    ws.onclose = ()=>{ if(self.ws!==ws) return; dropAll(); if(self.destroyed) return;
      if(opened) self.emit('disconnected'); else self.emit('error', {type:'network'}); };
  }
  self.reconnect = ()=>{ if(!self.destroyed){ try{ self.ws && self.ws.close(); }catch(e){} openSocket(); } };
  self.destroy = ()=>{ self.destroyed=true; dropAll(); try{ self.ws && self.ws.close(); }catch(e){} };
  // Client side: each connection to a host is its own WebSocket.
  self.connect = (room)=>{
    const ws = new WebSocket(wsUrl());
    const c = Object.assign(Emitter(), { open:false, peer:room,
      send(data){ if(ws.readyState===1) ws.send(JSON.stringify({op:'msg', data})); },
      close(){ try{ ws.close(); }catch(e){} } });
    ws.onopen = ()=>ws.send(JSON.stringify({op:'join', room}));
    ws.onmessage = ev=>{
      let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
      if(m.op==='joined'){ c.open=true; c.emit('open'); }
      else if(m.op==='error' && m.code==='no-room'){ self.emit('error', {type:'peer-unavailable'}); try{ ws.close(); }catch(e){} }
      else if(m.op==='msg'){ c.emit('data', m.data); }
    };
    ws.onclose = ()=>{ const was=c.open; c.open=false; if(was) c.emit('close'); };
    return c;
  };
  setTimeout(openSocket, 0);
  return self;
}
const PeerImpl = TRANSPORT==='ws' ? WsPeer : (typeof Peer==='undefined' ? null : Peer);

let NET = { role:null, peer:null, conn:null, code:null, conns:new Map(), retry:null };
let G = null;      // host only: full state
let V = null;      // the view we render

function toast(msg, info){ const t=$('toast'); t.textContent=msg; t.className=info?'info':''; clearTimeout(t._h); t._h=setTimeout(()=>t.className='hidden',3200); }
function randCode(){ const a='ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<4;i++) s+=a[Math.floor(Math.random()*a.length)]; return s; }
function rid(){ return Math.random().toString(36).slice(2,10); }
function myName(){ const n=$('name').value.trim(); if(!n){ toast('Enter your name first'); return null; } store.set(NET_CFG.storage+'-name',n); return n; }
function show(id){ ['landing','lobby','game'].forEach(x=>$(x).classList.toggle('hidden',x!==id)); }

// ---------------- HOST ----------------
function hostStart(name, resume){
  NET.role='host';
  const code = resume ? resume.code : randCode();
  if(resume){ G = resume.G; G.players.forEach(p=>p.online = p.id==='host' || !!p.bot); }   // bots live in the host's browser
  else { G = Engine.newGame(); Engine.addPlayer(G,'host',name,'host'); }
  $('btnCreate').disabled = true; $('btnCreate').textContent = 'Creating…';
  getIce().then(ice=>{ NET.ice = ice; openHostPeer(code, 0); });
}
function openHostPeer(code, attempt){
  if(!PeerImpl){ toast('Could not load the networking library — check your internet connection.'); return; }
  const peer = TRANSPORT==='ws' ? new WsPeer(PREFIX+code) : new Peer(PREFIX+code, { config: NET.ice || ICE, ...PEER_OPTS });
  NET.peer = peer;
  peer.on('open', ()=>{ NET.code=code; hostBroadcast(); toast('Game hosted — code '+code, true); });
  peer.on('error', e=>{
    if(e.type==='unavailable-id'){
      peer.destroy();
      if(G.phase==='lobby' && G.players.length===1 && attempt<3) return openHostPeer(randCode(), attempt+1);
      if(attempt<6) return setTimeout(()=>openHostPeer(code, attempt+1), 4000); // old session still registered
      toast('That game code is busy. Try again in a minute.');
    } else if(e.type==='network' || e.type==='server-error' || e.type==='socket-error'){ toast('Connection to matchmaking server lost — retrying…'); }
    else console.warn(e);
  });
  peer.on('disconnected', ()=>{ setTimeout(()=>{ try{ if(!peer.destroyed) peer.reconnect(); }catch(e){} }, 2000); });
  peer.on('connection', conn=>{
    NET.conns.set(conn, null);
    conn.on('data', d=>hostHandle(conn,d));
    conn.on('error', e=>console.warn('conn error', e));
    conn.on('close', ()=>{ const pid=NET.conns.get(conn); NET.conns.delete(conn);
      const p = G.players.find(p=>p.id===pid);
      if(p && ![...NET.conns.values()].includes(pid)){
        if(G.phase==='lobby'){ G.players=G.players.filter(q=>q!==p); }
        else { p.online=false; G.log.push(p.name+' disconnected.'); }
        hostBroadcast();
      }
    });
  });
}
function hostHandle(conn, d){
  if(!d || typeof d!=='object') return;
  if(d.t==='hello'){
    const token = String(d.token||'').slice(0,40);
    let p = G.players.find(p=>p.token===token && p.id!=='host');
    if(!p){
      if(G.phase!=='lobby'){ conn.send({t:'fatal', msg:'This game has already started.'}); return; }
      try { Engine.addPlayer(G, 'p'+rid(), d.name, token); } catch(e){ conn.send({t:'fatal', msg:e.message}); return; }
      p = G.players[G.players.length-1];
    } else { p.online=true; if(G.phase!=='lobby') G.log.push(p.name+' reconnected.'); }
    NET.conns.set(conn, p.id);
    conn.send({t:'welcome', pid:p.id, code:NET.code});
    hostBroadcast();
  } else if(d.t==='action'){
    const pid = NET.conns.get(conn); if(!pid) return;
    try { Engine.act(G, pid, d.a||{}); hostBroadcast(); } catch(e){ conn.send({t:'error', msg:e.message}); }
  }
}
function hostBroadcast(){
  for(const [conn,pid] of NET.conns){ if(pid && conn.open){ try{ conn.send({t:'state', view:Engine.view(G,pid), code:NET.code}); }catch(e){} } }
  V = Engine.view(G,'host');
  if(!(NET_CFG.sandboxNoSave && NET.code==='TEST')){ if(G.phase==='over') store.del(NET_CFG.storage+'-host'); else store.set(NET_CFG.storage+'-host', JSON.stringify({code:NET.code, G})); }
  render();
}

// ---------------- CLIENT ----------------
function joinStatus(msg, bad){ const j=$('joinStatus'); j.classList.toggle('hidden', !msg); j.textContent=msg||''; j.style.color = bad ? '#ef7a6c' : 'var(--text)'; }
function joinFail(msg){
  clearTimeout(NET.joinTimer); joinStatus(msg, true);
  try{ NET.peer && NET.peer.destroy(); }catch(e){}
  NET.role=null; NET.stage=0; $('btnJoin').disabled=false; $('btnJoin').textContent='Join';
}
async function clientJoin(code, name){
  if(!PeerImpl){ joinFail('Could not load the networking library — check your internet connection.'); return; }
  if(NET.role) return;
  NET.role='client'; NET.code=code; NET.stage=0;
  $('btnJoin').disabled=true; $('btnJoin').textContent='Joining…';
  joinStatus('Step 1/3: contacting the matchmaking server…');
  let token = store.get(NET_CFG.storage+'-token-'+code); if(!token){ token=rid()+rid(); store.set(NET_CFG.storage+'-token-'+code, token); }
  NET.ice = await getIce();
  NET.peer = TRANSPORT==='ws' ? new WsPeer(undefined) : new Peer(undefined, { config: NET.ice, ...PEER_OPTS });
  clearTimeout(NET.joinTimer);
  NET.joinTimer = setTimeout(()=>{
    if(V) return;
    if(NET.stage===0) joinFail(TRANSPORT==='ws' ? 'Could not reach the game server. Check your internet and try again.' : 'Could not reach the matchmaking server. Check your internet, turn off adblock/VPN for this page, and try again.');
    else if(NET.stage===1) joinFail(TRANSPORT==='ws' ? 'Reached the game server but could not join game '+code+'. Try again.' : 'Found game '+code+' but could not connect to the host. Your networks are blocking a direct connection (common on mobile data and work Wi-Fi). Try again, or try a different network.');
    else joinFail('Connected, but the host did not answer. Ask the host to reload and resume the game.');
  }, 20000);
  NET.peer.on('open', ()=>{ NET.stage=1; joinStatus('Step 2/3: found the server, connecting to host '+code+'…'); connectToHost(name, token); });
  NET.peer.on('error', e=>{
    if(e.type==='peer-unavailable'){ if(!V){ joinFail('No game found with code '+code+'. Check the code, and make sure the host\'s tab is still open.'); } else scheduleReconnect(name, token); }
    else if(e.type==='network'||e.type==='server-error'||e.type==='socket-error'){ toast('Connection problem — retrying…'); }
    else console.warn(e);
  });
  NET.peer.on('disconnected', ()=>{ setTimeout(()=>{ try{ if(!NET.peer.destroyed) NET.peer.reconnect(); }catch(e){} }, 2000); });
}
function connectToHost(name, token){
  const conn = NET.peer.connect(PREFIX+NET.code, { reliable:true });
  NET.conn = conn;
  conn.on('open', ()=>{ NET.stage=2; if(!V) joinStatus('Step 3/3: connected, joining the game…'); conn.send({t:'hello', name, token}); });
  conn.on('error', e=>console.warn('conn error', e));
  conn.on('data', d=>{
    if(d.t==='welcome'){ clearTimeout(NET.joinTimer); joinStatus(''); toast('Connected', true); }
    else if(d.t==='state'){ V=d.view; render(); }
    else if(d.t==='error'){ toast(d.msg); }
    else if(d.t==='fatal'){ show('landing'); joinFail(d.msg); }
  });
  conn.on('close', ()=>{ if(NET.role==='client' && V && V.phase!=='over'){ toast('Lost connection to host — reconnecting…'); scheduleReconnect(name, token); } });
}
function scheduleReconnect(name, token){ clearTimeout(NET.retry); NET.retry=setTimeout(()=>{ if(NET.peer && !NET.peer.destroyed) connectToHost(name, token); }, 3000); }

function send(a){
  if(NET.role==='host'){ try { Engine.act(G,'host',a); hostBroadcast(); } catch(e){ toast(e.message); } }
  else if(NET.conn && NET.conn.open) NET.conn.send({t:'action', a});
  else toast('Not connected');
}


// ---------------- LANDING ----------------
// Wires the landing/lobby buttons. Call once, after the game has set up its own UI handlers.
function netInitLanding(){
  $('name').value = store.get(NET_CFG.storage+'-name') || '';
  const hashCode = (location.hash||'').replace('#','').toUpperCase(); if(/^[A-Z0-9]{4}$/.test(hashCode)) $('joinCode').value=hashCode;
  $('btnCreate').onclick=()=>{ const n=myName(); if(n) hostStart(n); };
  $('btnJoin').onclick=()=>{ const n=myName(); const c=$('joinCode').value.trim().toUpperCase(); if(!n) return; if(!/^[A-Z0-9]{4}$/.test(c)){ toast('Enter the 4-letter code'); return; } clientJoin(c,n); };
  $('joinCode').addEventListener('keydown', e=>{ if(e.key==='Enter') $('btnJoin').click(); });
  $('btnStart').onclick=()=>{ try{ Engine.start(G); hostBroadcast(); }catch(e){ toast(e.message); } };
  $('btnCopy').onclick=()=>{ const link=location.href.split('#')[0]+'#'+NET.code; (navigator.clipboard?navigator.clipboard.writeText(link):Promise.reject()).then(()=>toast('Invite link copied', true), ()=>toast(link, true)); };
  try{
    const saved = JSON.parse(store.get(NET_CFG.storage+'-host')||'null');
    if(saved && saved.G && saved.G.phase!=='lobby' && saved.G.phase!=='over'){
      $('resumeWrap').classList.remove('hidden'); $('btnResume').textContent = `Resume your hosted game (${saved.code})`;
      $('btnResume').onclick=()=>{ hostStart(null, saved); };
    }
  }catch(e){}
  window.addEventListener('beforeunload', e=>{ if(NET.role==='host' && !(NET_CFG.sandboxNoSave && NET.code==='TEST') && G && G.phase!=='lobby' && G.phase!=='over'){ e.preventDefault(); e.returnValue=''; } });
}
