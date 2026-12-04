// Shared networking for every game in this repo: transports (PeerJS/WebRTC + Metered TURN, or the
// self-hosted WebSocket relay in server/server.js), host/client lobby, reconnect, autosave/resume.
// Not a module: each game's build inlines this file into its main <script> (placeholder /*__NET__*/),
// so it shares globals with the game code.
//
// The build defines, from games.json:   const NET_CFG = { id, prefix, storage, sandboxNoSave, home };
//   id      - the game id (games.json), written into game records
//   prefix  - room id prefix, e.g. 'amberline-v1-' (the server only accepts prefixes listed in games.json)
//   storage - localStorage key prefix: <storage>-name, <storage>-token-<CODE>, <storage>-host
//   sandboxNoSave - don't autosave / warn on unload in the ?sandbox game (NET.code === 'TEST')
//   home    - relative URL of the game picker from this game's folder ("← Main menu" on landing, lobby and results)
// The game must define: $ (getElementById), Engine (newGame/addPlayer/act/view/start), render(), showResults() and a
// modalKind variable ('results' / 'resultsClosed' while the results are shown / closed on purpose).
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
function WsPeer(id, key){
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
    ws.onopen = ()=>{ if(id) ws.send(JSON.stringify({op:'host', room:id, key})); else { opened=true; self.emit('open', null); } };
    ws.onmessage = ev=>{
      let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
      if(m.op==='hosted'){ opened=true; self.emit('open', id); }
      else if(m.op==='error' && m.code==='taken'){ self.emit('error', {type:'unavailable-id', migrated:!!m.migrated}); }
      else if(m.op==='error' && m.code==='snapshot-too-big'){ console.warn('game snapshot too big for the server'); }
      else if(m.op==='peer-open'){ const c=hostConn(m.id); self.conns.set(m.id,c); self.emit('connection', c); setTimeout(()=>c.emit('open'),0); }
      else if(m.op==='peer-close'){ const c=self.conns.get(m.id); if(c){ self.conns.delete(m.id); if(c.open){ c.open=false; c.emit('close'); } } }
      else if(m.op==='msg'){ const c=self.conns.get(m.from); if(c) c.emit('data', m.data); }
    };
    ws.onclose = ()=>{ if(self.ws!==ws) return; dropAll(); if(self.destroyed) return;
      if(opened) self.emit('disconnected'); else self.emit('error', {type:'network'}); };
  }
  self.reconnect = ()=>{ if(!self.destroyed){ try{ self.ws && self.ws.close(); }catch(e){} openSocket(); } };
  // host: the latest full game state for the server (mid-game host migration); over=true drops it
  self.snapshot = (data, over)=>{ if(self.ws && self.ws.readyState===1) self.ws.send(JSON.stringify(over ? {op:'snapshot', over:true} : {op:'snapshot', data})); };
  // closing a socket that is still connecting reports an error (node's ws throws it if nobody listens): ignore it
  self.destroy = ()=>{ self.destroyed=true; dropAll(); try{ if(self.ws){ self.ws.onerror=()=>{}; self.ws.close(); } }catch(e){} };
  // Client side: each connection to a host is its own WebSocket.
  self.connect = (room, opts)=>{
    const ws = new WebSocket(wsUrl());
    const c = Object.assign(Emitter(), { open:false, peer:room,
      send(data){ if(ws.readyState===1) ws.send(JSON.stringify({op:'msg', data})); },
      close(){ try{ ws.close(); }catch(e){} } });
    ws.onopen = ()=>ws.send(JSON.stringify({op:'join', room}));
    ws.onmessage = ev=>{
      let m; try{ m=JSON.parse(ev.data); }catch(e){ return; }
      if(m.op==='joined'){ c.open=true; if(opts && opts.token) ws.send(JSON.stringify({op:'whoami', token:opts.token})); c.emit('open'); }
      else if(m.op==='host-lost'){ c.emit('hostlost'); }
      else if(m.op==='host-back'){ c.emit('hostback'); }
      else if(m.op==='promote'){ c.emit('promote', m); }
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
// PeerJS keeps a data connection "open" when its WebRTC connection fails (closed tab, lost network) and never fires
// 'close'. Watch the connection state and report a dead connection once: failed/closed at once, disconnected after ~6 s.
function netWatchConn(conn, onDead){
  if(TRANSPORT!=='peer') return;
  let bad=0, done=false;
  const iv=setInterval(()=>{
    if(done) return clearInterval(iv);
    const pc=conn.peerConnection, s=pc && (pc.connectionState || pc.iceConnectionState);
    if(s==='failed' || s==='closed') bad=99; else if(s==='disconnected') bad++; else bad=0;
    if(bad>=3){ done=true; clearInterval(iv); try{ conn.close(); }catch(e){} onDead(); }
  }, 2000);
  conn.on('close', ()=>{ done=true; clearInterval(iv); });
}

let NET = { role:null, peer:null, conn:null, code:null, conns:new Map(), retry:null, me:'host' };
let G = null;      // host only: full state
let V = null;      // the view we render

function toast(msg, info){ const t=$('toast'); t.textContent=msg; t.className=info?'info':''; clearTimeout(t._h); t._h=setTimeout(()=>t.className='hidden',3200); }
function randCode(){ const a='ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<4;i++) s+=a[Math.floor(Math.random()*a.length)]; return s; }
function rid(){ return Math.random().toString(36).slice(2,10); }
function myName(){ const n=$('name').value.trim(); if(!n){ toast('Enter your name first'); return null; } store.set(NET_CFG.storage+'-name',n); return n; }
function show(id){ ['landing','lobby','game'].forEach(x=>$(x).classList.toggle('hidden',x!==id)); }

// ---------------- HOST ----------------
function hostStart(name, resume){
  NET.role='host'; NET.resuming=!!resume;
  const code = resume ? resume.code : randCode();
  // the host's own seat has a secret token (stored like a player's), so after a host migration the old host
  // can rejoin their seat as a normal player
  if(resume){ G = resume.G; NET.me = G.hostId || 'host'; G.players.forEach(p=>p.online = p.id===NET.me || !!p.bot); }   // bots live in the host's browser
  else { NET.me='host'; G = Engine.newGame(); Engine.addPlayer(G,'host',name,rid()+rid()); G.hostId='host'; }
  $('btnCreate').disabled = true; $('btnCreate').textContent = 'Creating…';
  getIce().then(ice=>{ NET.ice = ice; openHostPeer(code, 0); });
}
function openHostPeer(code, attempt, key){
  if(!PeerImpl){ toast('Could not load the networking library — check your internet connection.'); return; }
  const peer = TRANSPORT==='ws' ? new WsPeer(PREFIX+code, key) : new Peer(PREFIX+code, { config: NET.ice || ICE, ...PEER_OPTS });
  NET.peer = peer;
  peer.on('open', ()=>{
    NET.code=code; NET.resuming=false;
    const me=G.players.find(p=>p.id===NET.me); if(me && me.token) store.set(NET_CFG.storage+'-token-'+code, me.token);
    hostBroadcast();
    if(NET.takeover){ NET.takeover=false; toast('You are now the host', true); } else toast('Game hosted — code '+code, true);
  });
  peer.on('error', e=>{
    if(e.type==='unavailable-id'){
      peer.destroy();
      // another player took over as host of this running game meanwhile (self-hosted server): rejoin your seat as a player
      if(e.migrated && G && G.phase!=='lobby'){ const nm=(G.players.find(p=>p.id===NET.me)||{}).name || store.get(NET_CFG.storage+'-name') || 'Player'; NET.role=null; NET.resuming=false; G=null; toast('Another player took over as host — you rejoin as a player', true); return clientJoin(code, nm); }
      // taking over a lobby, but someone else got there first: join them instead
      if(NET.takeover && attempt>=4){ const nm=(G.players.find(p=>p.id===NET.me)||{}).name; NET.takeover=false; NET.role=null; G=null; return clientJoin(code, nm); }
      if(!NET.takeover && G.phase==='lobby' && G.players.length===1 && attempt<3) return openHostPeer(randCode(), attempt+1);
      if(attempt<6) return setTimeout(()=>openHostPeer(code, attempt+1, key), NET.takeover ? 2000 : 4000); // old session still registered
      toast('That game code is busy. Try again in a minute.');
    } else if(e.type==='network' || e.type==='server-error' || e.type==='socket-error'){ toast('Connection to matchmaking server lost — retrying…'); }
    else console.warn(e);
  });
  peer.on('disconnected', ()=>{ setTimeout(()=>{ try{ if(!peer.destroyed) peer.reconnect(); }catch(e){} }, 2000); });
  peer.on('connection', conn=>{
    NET.conns.set(conn, null);
    conn.on('data', d=>hostHandle(conn,d));
    conn.on('error', e=>console.warn('conn error', e));
    const gone = ()=>{ if(!NET.conns.has(conn)) return; const pid=NET.conns.get(conn); NET.conns.delete(conn);
      const p = G.players.find(p=>p.id===pid);
      if(p && ![...NET.conns.values()].includes(pid)){
        if(G.phase==='lobby'){ G.players=G.players.filter(q=>q!==p); }
        else { p.online=false; G.log.push(p.name+' disconnected.'); }
        hostBroadcast();
      }
    };
    conn.on('close', gone);
    netWatchConn(conn, gone);
  });
}
function hostHandle(conn, d){
  if(!d || typeof d!=='object') return;
  if(d.t==='hello'){
    const token = String(d.token||'').slice(0,40);
    let p = token ? G.players.find(p=>p.token===token && p.id!==NET.me) : null;
    // after a lobby host migration the new host knows the players by id only (tokens are never shared)
    if(!p && G.phase==='lobby' && d.pid) p = G.players.find(q=>q.id===d.pid && !q.token && !q.bot && q.id!==NET.me);
    if(p && !p.token) p.token = token;
    if(!p){
      if(G.phase!=='lobby'){ conn.send({t:'fatal', msg:'This game has already started.'}); return; }
      try { Engine.addPlayer(G, 'p'+rid(), d.name, token); } catch(e){ conn.send({t:'fatal', msg:e.message}); return; }
      p = G.players[G.players.length-1];
    } else { p.online=true; if(G.phase!=='lobby') G.log.push(p.name+' reconnected.'); }
    NET.conns.set(conn, p.id);
    conn.send({t:'welcome', pid:p.id, code:NET.code});
    if(NET.notice && Date.now()-NET.notice.at < 120000) conn.send({t:'notice', msg:NET.notice.msg});
    hostBroadcast();
  } else if(d.t==='action'){
    const pid = NET.conns.get(conn); if(!pid) return;
    try { Engine.act(G, pid, d.a||{}); hostBroadcast(); } catch(e){ conn.send({t:'error', msg:e.message}); }
  }
}
function hostBroadcast(){
  G.hostId = NET.me;
  // in the lobby the host is always the first player (the engines check players[0] for lobby actions)
  if(G.phase==='lobby' && G.players[0] && G.players[0].id!==NET.me){ const i=G.players.findIndex(p=>p.id===NET.me); if(i>0) G.players.unshift(G.players.splice(i,1)[0]); }
  // the lobby itself (without tokens) goes to everyone, so the next player can take over if the host leaves
  const lobby = G.phase==='lobby' ? JSON.parse(JSON.stringify(G, (k,v)=>k==='token' ? null : v)) : null;
  const ratings = G.phase==='over' && G.record && G.record.ratings || undefined;
  for(const [conn,pid] of NET.conns){ if(pid && conn.open){ try{ conn.send({t:'state', view:Engine.view(G,pid), code:NET.code, lobby, hostId:NET.me, ratings}); }catch(e){} } }
  V = Engine.view(G,NET.me);
  netSafe('snapshot', netSnapshot);
  // game-end extras (record, autosave) must never stop the board or the results from showing
  if(G.phase==='over') netSafe('game record', netFinishRecord);
  netSafe('autosave', ()=>{ if(!(NET_CFG.sandboxNoSave && NET.code==='TEST')){ if(G.phase==='over') store.del(NET_CFG.storage+'-host'); else store.set(NET_CFG.storage+'-host', JSON.stringify({code:NET.code, G})); } });
  netRender();
}

// Self-hosted server only: after every change the server keeps the latest full state of a running game, so another
// player can take over as host if this one disappears (see server/server.js). Not on GitHub Pages: there the state
// (with hidden cards) would have to go to a player's browser.
const MAX_SNAPSHOT = 2*1024*1024;
function netSnapshot(){
  if(TRANSPORT!=='ws' || !NET.peer || !NET.peer.snapshot || NET.code==='TEST' || !G || G.phase==='lobby') return;
  if(G.phase==='over'){ if(!NET.snapOver){ NET.snapOver=true; NET.peer.snapshot(null, true); } return; }
  NET.snapOver=false;
  const s=JSON.stringify(G);
  if(s.length > MAX_SNAPSHOT){ console.warn('game state too big for a server snapshot'); return; }
  NET.peer.snapshot(s);
}

// ---------------- CLIENT ----------------
function joinStatus(msg, bad){ const j=$('joinStatus'); j.classList.toggle('hidden', !msg); j.textContent=msg||''; j.style.color = bad ? '#ef7a6c' : 'var(--text)'; }
function joinFail(msg){
  clearTimeout(NET.joinTimer); joinStatus(msg, true);
  try{ NET.peer && NET.peer.destroy(); }catch(e){}
  NET.role=null; NET.stage=0; $('btnJoin').disabled=false; $('btnJoin').textContent='Join';
}
async function clientJoin(code, name){
  NET.myName = name;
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
  const conn = NET.peer.connect(PREFIX+NET.code, { reliable:true, token });
  NET.conn = conn;
  const hello = ()=>conn.send({t:'hello', name, token, pid: V ? V.me : undefined});
  conn.on('open', ()=>{ NET.stage=2; if(!V) joinStatus('Step 3/3: connected, joining the game…'); hello(); });
  conn.on('error', e=>console.warn('conn error', e));
  conn.on('data', d=>{
    if(conn!==NET.conn) return;
    if(d.t==='welcome'){ clearTimeout(NET.joinTimer); clearTimeout(NET.takeoverTimer); NET.takeoverTimer=null; joinStatus(''); netWait(false); toast('Connected', true); }
    else if(d.t==='state'){ V=d.view; NET.ratings = V.phase==='over' ? d.ratings || NET.ratings : null; if(d.lobby) NET.lobbyG=d.lobby; else if(V.phase!=='lobby') NET.lobbyG=null; if(d.hostId) NET.hostId=d.hostId; netWait(false); netRender(); }
    else if(d.t==='notice'){ toast(d.msg, true); }
    else if(d.t==='ratings'){ NET.ratings=d.ratings; netSafe('ratings', netUpdateRatings); }
    else if(d.t==='leaving'){ netLobbySuccession(name, token, true); }
    else if(d.t==='error'){ toast(d.msg); }
    else if(d.t==='fatal'){ show('landing'); joinFail(d.msg); }
  });
  // self-hosted server, running game: the host dropped (the server keeps us connected), came back, or picked us
  conn.on('hostlost', ()=>{ if(conn===NET.conn) netWait(true); });
  conn.on('hostback', ()=>{ if(conn===NET.conn) hello(); });
  conn.on('promote', m=>{ if(conn===NET.conn) netBecomeHost(m, token); });
  let closed=false;
  const lost = ()=>{
    if(closed) return; closed=true;
    if(conn!==NET.conn || NET.role!=='client' || !V || V.phase==='over') return;
    if(V.phase==='lobby' && NET.lobbyG){ netLobbySuccession(name, token, false); if(NET.role!=='client') return; }
    else netWait(true);
    scheduleReconnect(name, token);
  };
  conn.on('close', lost);
  netWatchConn(conn, lost);
}
// ---- host migration ----
// "Waiting for the host" notice while a running game has no host
function netWait(on){
  NET.waiting = !!on;
  if(typeof document==='undefined') return;
  let w=document.getElementById('netWait');
  if(!w){ if(!on) return; w=document.createElement('div'); w.id='netWait'; w.style.cssText='position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:60;background:#1d2328ee;color:#fff;border:1px solid #ffb84d;border-radius:12px;padding:8px 14px;font:600 13.5px system-ui;max-width:92vw;text-align:center;box-shadow:0 6px 20px #0008'; document.body.appendChild(w); }
  w.textContent = TRANSPORT==='ws' ? 'Waiting for the host to come back… If they are not back within 30 s, the next player takes over.' : 'Waiting for the host to come back…';
  w.style.display = on ? 'block' : 'none';
}
// lobby: the host left. Everyone picks the same successor — the next human in lobby order — who reopens the room
// under the same code; the others' reconnect loop finds them. If that player doesn't show up, the next one tries.
function netLobbySuccession(name, token, graceful){
  if(NET.role!=='client' || NET.takeoverTimer || !NET.lobbyG || !V) return;
  const L=NET.lobbyG, old=NET.hostId || L.players[0].id;
  const humans=L.players.filter(p=>!p.bot && p.id!==old), rank=humans.findIndex(p=>p.id===V.me);
  if(rank<0) return;
  toast(rank===0 ? 'The host left — you become the host…' : 'The host left — '+humans[0].name+' becomes the host…', true);
  NET.takeoverTimer=setTimeout(()=>{ NET.takeoverTimer=null; if(NET.role==='client') netLobbyTakeOver(token); }, rank===0 ? (graceful?300:800) : 1500+rank*12000);
}
function netLobbyTakeOver(token){
  const L=JSON.parse(JSON.stringify(NET.lobbyG)), old=NET.hostId || L.players[0].id;
  L.players=L.players.filter(p=>p.id!==old);
  const i=L.players.findIndex(p=>p.id===V.me); if(i<0) return;
  const me=L.players.splice(i,1)[0]; me.token=token; me.online=true; L.players.unshift(me);
  L.players.forEach(p=>{ if(!p.bot && p!==me) p.online=false; });
  clearTimeout(NET.retry); clearTimeout(NET.joinTimer);
  const conn=NET.conn, peer=NET.peer; NET.conn=null;
  try{ conn && conn.close(); }catch(e){} try{ peer && peer.destroy(); }catch(e){}
  NET.role='host'; NET.me=me.id; NET.conns=new Map(); NET.takeover=true; NET.lobbyG=null;
  G=L; G.hostId=me.id;
  NET.notice={ msg: me.name+' is now the host', at: Date.now() };
  if(Array.isArray(G.log)) G.log.push(me.name+' is now the host.');
  openHostPeer(NET.code, 0);
}
// running game, self-hosted server: the server picked us (with the latest snapshot) to continue as host
function netBecomeHost(m, token){
  let g; try{ g=JSON.parse(m.snapshot); }catch(e){ return; }
  const me=g.players.find(p=>p.token===token); if(!me) return;
  const old=g.hostId || 'host', oldP=g.players.find(p=>p.id===old);
  clearTimeout(NET.retry);
  const clientPeer=NET.peer; NET.conn=null;
  NET.role='host'; NET.me=me.id; NET.conns=new Map(); NET.takeover=true;
  G=g; G.hostId=me.id;
  G.players.forEach(p=>p.online = p.id===me.id || !!p.bot);   // the others come back with their hello
  NET.notice={ msg: me.name+' is now the host', at: Date.now() };
  if(Array.isArray(G.log)) G.log.push((oldP ? oldP.name : 'The host')+' left — '+me.name+' is now the host.');
  netWait(false);
  openHostPeer(NET.code, 0, m.key);
  setTimeout(()=>{ try{ clientPeer && clientPeer.destroy(); }catch(e){} }, 2000);   // our old player connection
}
function scheduleReconnect(name, token){ clearTimeout(NET.retry); NET.retry=setTimeout(()=>{ if(NET.peer && !NET.peer.destroyed) connectToHost(name, token); }, 3000); }

function send(a){
  if(NET.role==='host'){ try { Engine.act(G,NET.me,a); hostBroadcast(); } catch(e){ toast(e.message); } }
  else if(NET.conn && NET.conn.open) NET.conn.send({t:'action', a});
  else toast('Not connected');
}


// ---------------- RENDER + RESULTS GUARD ----------------
// Run a step, log any error, never let it break the caller.
function netSafe(what, fn){ try{ return fn(); }catch(e){ console.error('['+what+'] failed:', e); } }
// Render the view; when the game is over, make sure the results screen is up afterwards, whatever else
// happened (an error while rendering, sounds, records, or a panel that closed itself right after the last move).
function netRender(){
  netSafe('render', ()=>render());
  if(V && V.phase==='over') setTimeout(()=>{ netEnsureResults(); netSafe('menu', netMenuOnResults); }, 0);
  netSafe('menu', netMenuNote);
}
function netEnsureResults(){
  if(!V || V.phase!=='over') return;
  let kind=null; try{ kind=modalKind; }catch(e){}
  if(kind==='results' || kind==='resultsClosed') return;      // showing, or closed on purpose ("Look at the board")
  try{ showResults(); return; }catch(e){ console.error('[results] failed, showing a plain table instead:', e); }
  // last resort: a plain results table from the view
  try{
    const R=(V.results||[]).slice(), num=r=>r.total!==undefined?r.total:r.vp!==undefined?r.vp:r.score;
    const box=document.getElementById('modalBox'), m=document.getElementById('modal');
    box.innerHTML='<h2>Game over</h2><table class="res"><tr><th>Player</th><th>Points</th></tr>'+R.map(r=>'<tr><td>'+esc(r.name)+'</td><td><b>'+num(r)+'</b></td></tr>').join('')+'</table>'
      +netRecordHTML()+'<button style="width:100%;margin-top:12px" id="rFallbackClose">Close</button>';
    m.classList.remove('sheet'); m.classList.remove('hidden');
    try{ modalKind='results'; }catch(e){}
    document.getElementById('rFallbackClose').onclick=()=>{ m.classList.add('hidden'); try{ modalKind='resultsClosed'; }catch(e){} };
    netWireRecord();
  }catch(e){ console.error('[results] fallback failed:', e); }
}

// ---------------- GAME RECORDS ----------------
// The host records every game: seed, options, players, every successful action (player + time), results.
// Engines are seeded (g.seed), so seed + actions replays the game exactly (shared/records.js, npm run analyze).
// At the end: on the self-hosted server (ws) the record is POSTed to /records (saved in server/records/,
// never served); everywhere the host gets a "Download game record" button on the results screen.
// The record lives in G (G.record), so it survives autosave + Resume.
const REC_FORMAT = 1;
NET.lastRecord = null;
function recIsBot(p){ return !!p.bot || (NET.code==='TEST' && p.id!=='host'); }
(function(){
  const _start = Engine.start, _act = Engine.act;
  Engine.start = function(g, seed){
    const lobby = g.players.map(p=>({ id:p.id, name:p.name, bot:recIsBot(p) }));
    const out = _start.call(this, g, seed);
    if(g===G) g.record = { format:REC_FORMAT, game:NET_CFG.id, id:(NET.code||'X')+'-'+Date.now().toString(36)+'-'+rid().slice(0,4), seed:g.seed,
      options: g.options ? JSON.parse(JSON.stringify(g.options)) : null, room:NET.code, sandbox:NET.code==='TEST', transport:TRANSPORT,
      startedAt:new Date().toISOString(), lobby, players:g.players.map((p,i)=>({ id:p.id, name:p.name, seat:i, bot:recIsBot(p) })), actions:[] };
    return out;
  };
  Engine.act = function(g, pid, a){
    const out = _act.call(this, g, pid, a);   // throws on an illegal action: nothing is recorded
    if(g===G && g.record && !g.record.endedAt) g.record.actions.push({ t: Date.now()-Date.parse(g.record.startedAt), p:pid, a:JSON.parse(JSON.stringify(a)) });
    return out;
  };
})();
function netFinishRecord(){
  const r=G && G.record; if(!r || r.endedAt) return;
  r.endedAt=new Date().toISOString();
  r.results=G.results||null; r.winner=G.winner || (G.results && G.results[0] && G.results[0].id) || null;
  NET.lastRecord=r; r.upload = (TRANSPORT==='ws' && !r.sandbox) ? 'sending' : 'none';
  if(r.upload==='sending'){
    const body=JSON.stringify(Object.assign({}, r, {upload:undefined}));
    fetch('/records', { method:'POST', headers:{'Content-Type':'application/json'}, body })
      .then(res=>{ r.upload = res.ok ? 'saved' : 'failed'; return res.ok ? res.json().catch(()=>null) : null; }, ()=>{ r.upload='failed'; return null; })
      .then(j=>{
        // the server answers with the rating changes this game made (server/stats.js): show them, and tell the players
        if(j && j.ratings){ r.ratings=j.ratings; for(const [conn,pid] of NET.conns){ if(pid && conn.open){ try{ conn.send({t:'ratings', ratings:j.ratings}); }catch(e){} } } }
        const s=document.getElementById('recStatus'); if(s) s.textContent=recStatusText(r);
        netSafe('ratings', netUpdateRatings);
      });
  }
}
function recStatusText(r){ return r.upload==='saved' ? '✓ Game record saved on the server.' : r.upload==='sending' ? 'Saving the game record on the server…' : r.upload==='failed' ? 'Could not save the record on the server: download it instead.' : ''; }
// for the results screen: everyone gets the rating changes (or why there are none); the host also the record button
function netRecordHTML(){ let h=''; try{ h=netRatingsHTML(); }catch(e){ console.error('[ratings] failed:', e); }
  try{ return h+recordHTML(); }catch(e){ console.error('[record button] failed:', e); return h; } }
// ---- ratings on the results screen ----
// Self-hosted server: "+14 → 1052" per person once the server has saved the record. GitHub Pages: a one-line note.
function netRatingsHTML(){
  const box=inner=>'<div id="netRatings" style="margin-top:10px;font-size:13.5px;line-height:1.6">'+inner+'</div>';
  const muted=t=>'<span style="color:var(--muted,#9fa9b0)">'+t+'</span>';
  const statsLink=' <a href="/stats/" target="_blank" rel="noopener" style="color:inherit;white-space:nowrap">Stats →</a>';
  if(TRANSPORT!=='ws') return box(muted('Stats and ratings only count games played on the group server.'));
  if(NET.code==='TEST') return box(muted('Sandbox games don’t count toward stats.'));
  const R = NET.role==='host' ? (G && G.record && G.record.ratings) : NET.ratings;
  if(!R) return box('');
  if(!R.rated) return box(muted(R.reason==='bots' ? 'Games with bots count toward personal stats but don’t change ratings.' : 'Counted in personal stats. Ratings need 2+ players and no bots.')+statsLink);
  const order=((typeof V!=='undefined' && V && V.results) || []).map(x=>x.id);
  const list=Object.entries(R.changes||{}).sort((a,b)=>{ const i=order.indexOf(a[0]), j=order.indexOf(b[0]); return (i<0?99:i)-(j<0?99:j); });
  const me = typeof V!=='undefined' && V ? V.me : null;
  return box('<b>Ratings</b> '+list.map(([pid,c])=>{ const d=c.after-c.before, col=d>0?'#7fd18b':d<0?'#ef7a6c':'var(--muted,#9fa9b0)';
    return '<span style="white-space:nowrap;margin:0 10px 0 4px">'+(pid===me?'<b>':'')+netEsc(c.name)+(pid===me?'</b>':'')+' <span style="color:'+col+';font-weight:700">'+(d>0?'+':d<0?'−':'±')+Math.abs(d)+'</span> → '+c.after+'</span>'; }).join('')+statsLink);
}
const netEsc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function netUpdateRatings(){ if(typeof document==='undefined') return; const el=document.getElementById('netRatings'); if(el) el.outerHTML=netRatingsHTML(); }
function recordHTML(){ const r=NET.lastRecord; if(NET.role!=='host' || !r) return '';
  return `<div class="note" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button id="recDl" type="button">⬇ Download game record</button><span id="recStatus">${recStatusText(r)}</span></div>`; }
function netWireRecord(){ const b=document.getElementById('recDl'); if(!b) return;
  b.onclick=()=>{ const r=NET.lastRecord; if(!r) return; const out=Object.assign({}, r, {upload:undefined});
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(out)], {type:'application/json'}));
    a.download=`${r.game}-${r.endedAt.slice(0,16).replace(/[:T]/g,'-')}-${r.id}.json`; document.body.appendChild(a); a.click(); a.remove(); }; }

// ---------------- MAIN MENU ----------------
// "← Main menu" on the landing screen, in the lobby and on the results screen of every game (never during a game).
// The link is relative (NET_CFG.home), so it works on the self-hosted server and on GitHub Pages alike.
const HOME_URL = NET_CFG.home || '../home/';
function netMenuStyle(){
  if(typeof document==='undefined' || document.getElementById('netMenuCss')) return;
  const s=document.createElement('style'); s.id='netMenuCss';
  s.textContent='.net-menu-row{display:flex;align-items:center;gap:8px;margin:0 0 10px;flex-wrap:wrap}'
    +'.net-menu{display:inline-block;color:var(--muted,#aaa);text-decoration:none;font:600 13px system-ui;border:1px solid #ffffff33;border-radius:8px;padding:5px 11px;cursor:pointer}'
    +'.net-menu:hover{color:var(--text,#fff);border-color:#ffffff66}'
    +'.net-menu-note{font-size:11.5px;color:var(--muted,#aaa)}'
    +'.row .net-menu.net-menu-btn{flex:1;text-align:center;padding:9px 11px;font-size:14px}';
  document.head.appendChild(s);
}
// leave for the game picker: a player just leaves (the host drops them from the lobby); a host hands over first
function netLeave(){
  netSafe('leave', ()=>{
    if(NET.role==='client'){ NET.role=null; clearTimeout(NET.retry); try{ NET.conn && NET.conn.close(); }catch(e){} try{ NET.peer && NET.peer.destroy(); }catch(e){} }
    else if(NET.role==='host') netHostLeave();
  });
  setTimeout(()=>{ location.href = HOME_URL; }, 300);
}
function netHostLeave(){
  if(G && G.phase==='lobby') for(const [conn,pid] of NET.conns){ if(pid && conn.open){ try{ conn.send({t:'leaving'}); }catch(e){} } }
  const peer=NET.peer; NET.role=null;
  setTimeout(()=>{ try{ peer && peer.destroy(); }catch(e){} }, 150);
}
function netMenuLink(cls){ return `<a class="net-menu ${cls||''}" href="${HOME_URL}" data-net-menu="1">← Main menu</a>`; }
function netWireMenu(root){ root.querySelectorAll('[data-net-menu]').forEach(a=>a.onclick=e=>{ e.preventDefault(); netLeave(); }); }
function netAddMenu(){
  if(typeof document==='undefined') return;
  netMenuStyle();
  for(const id of ['landing','lobby']){
    const sec=document.getElementById(id); if(!sec) continue;
    const box=sec.querySelector('.box') || sec;
    if(box.querySelector('.net-menu')) continue;
    const row=document.createElement('div'); row.className='net-menu-row';
    row.innerHTML=netMenuLink()+(id==='lobby' ? '<span class="net-menu-note" id="netMenuNote"></span>' : '');
    box.insertBefore(row, box.firstChild);
    netWireMenu(row);
  }
}
// the results screen: next to "Play again" (or instead of the old "Back to menu", which only reloaded the game)
function netMenuOnResults(){
  if(typeof document==='undefined') return;
  const box=document.getElementById('modalBox'), close=document.getElementById('rClose');
  if(!box || !close || box.querySelector('.net-menu')) return;
  const old=document.getElementById('rMenu'); if(old) old.remove();
  netMenuStyle();
  close.insertAdjacentHTML('afterend', netMenuLink('net-menu-btn'));
  netWireMenu(close.parentNode);
}
// lobby note for the host's menu button
function netMenuNote(){
  if(typeof document==='undefined') return;
  const n=document.getElementById('netMenuNote'); if(!n) return;
  const others = NET.role==='host' && G && G.phase==='lobby' ? G.players.filter(p=>p.id!==NET.me && !p.bot).length : 0;
  n.textContent = others ? 'the next player becomes host' : '';
}

// ---------------- LANDING ----------------
// Wires the landing/lobby buttons. Call once, after the game has set up its own UI handlers.
function netInitLanding(){
  netAddMenu();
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
