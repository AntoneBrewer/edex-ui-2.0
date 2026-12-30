'use strict';
const $ = id => document.getElementById(id);
const cap = window.Capacitor;
const bridge = cap?.registerPlugin ? cap.registerPlugin('Termux') : cap?.Plugins?.Termux;
const sessions = new Map();
let active = null, connecting = false, themes = {}, lastNetwork = null;
const keyMap = { esc:'\x1b', tab:'\t', ctrlc:'\x03', ctrld:'\x04', up:'\x1b[A', down:'\x1b[B', left:'\x1b[D', right:'\x1b[C' };
const status = text => { $('status').textContent = text; };
const finite = number => typeof number === 'number' && Number.isFinite(number) && number >= 0;
const size = bytes => finite(bytes) ? (bytes / 1024 / 1024).toFixed(1) + ' MiB' : 'Unavailable';
async function native(method, args={}) {
    if (!bridge || !cap?.isNativePlatform?.()) throw new Error('Install and open the Android APK to use Termux.');
    return bridge[method](args);
}
function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i=0;i<bytes.length;i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
}
function decode(data) { return Uint8Array.from(atob(data), ch => ch.charCodeAt(0)); }
async function send(session, text) {
    if (!session || !sessions.has(session.id)) return;
    // Serialize output to keep rapid keystrokes and pastes in order.
    if ($('sound').checked) new Audio('vendor/keyboard.wav').play().catch(()=>{});
    session.pending = session.pending.catch(()=>{}).then(async () => {
        for (let i=0;i<text.length;) {
            let end = Math.min(i+8192,text.length);
            if (end<text.length && /[\uD800-\uDBFF]/.test(text[end-1])) end--;
            await native('write',{id:session.id,data:encode(text.slice(i,end))});
            i=end;
        }
    });
    session.pending.catch(e=>status(e.message));
}
function applyTheme() {
    const theme=themes[$('theme').value];
    if (!theme) return;
    document.documentElement.style.setProperty('--accent',theme.accent);
    for (const session of sessions.values()) {
        const t=theme.terminal || {};
        session.term.options.theme={...theme.colors,foreground:t.foreground,background:t.background,cursor:t.cursor};
    }
    // Persist appearance only; never credentials.
    localStorage.setItem('edex-theme',$('theme').value);
}
function resize(session) {
    if (!session || session.id!==active) return;
    session.fit.fit();
    native('resize',{id:session.id,cols:session.term.cols,rows:session.term.rows}).catch(()=>{});
}
function select(id) {
    active=id;
    for (const [key,s] of sessions) {
        s.pane.hidden=key!==id;
        s.tab.setAttribute('aria-selected',String(key===id));
    }
    $('empty').hidden=sessions.size>0;
    $('close-tab').disabled=!active;
    if (active) {
        const session=sessions.get(active);
        resize(session); session.term.focus();
        $('file-path').value=session.cwd || '.';
        browse(session,$('file-path').value);
    } else { $('files').replaceChildren(); $('file-status').textContent='Connect a terminal first.'; }
}
async function closeSession(session, reason='Disconnected') {
    if (!session || !sessions.has(session.id)) return;
    sessions.delete(session.id);
    clearTimeout(session.timer);
    session.term.dispose(); session.pane.remove(); session.tab.remove();
    native('disconnect',{id:session.id}).catch(()=>{});
    if (active===session.id) select(sessions.keys().next().value || null);
    status(reason);
}
async function poll(session) {
    if (!sessions.has(session.id)) return;
    try {
        const result=await native('read',{id:session.id});
        if (!sessions.has(session.id)) return;
        if (result.data) session.term.write(decode(result.data));
        if (result.closed) { await closeSession(session,'Termux session ended.'); return; }
        session.timer=setTimeout(()=>poll(session), result.data ? 20 : 100);
    } catch (error) { closeSession(session,error.message); }
}
function createSession(id) {
    const pane=document.createElement('div');
    pane.className='terminal-pane'; $('terminals').append(pane);
    const tab=document.createElement('button');
    tab.className='tab'; tab.setAttribute('role','tab'); tab.textContent='Shell '+(sessions.size+1);
    $('tabs').append(tab);
    const term=new Terminal({fontFamily:'monospace',fontSize:14,scrollback:2000,cursorBlink:true,allowProposedApi:true});
    const fit=new FitAddon.FitAddon();
    term.loadAddon(fit); term.open(pane);
    const s={id,pane,tab,term,fit,pending:Promise.resolve(),timer:null,cwd:'.',browseSeq:0};
    sessions.set(id,s);
    tab.addEventListener('click',()=>select(id));
    term.onData(text=>send(s,text));
    // OSC 7 updates are used only for a read-only directory listing.
    term.parser.registerOscHandler(7, value=>{
        try {
            const uri=new URL(value);
            if(uri.protocol==='file:' && (!uri.host || uri.host==='localhost' || uri.host==='127.0.0.1')) {
                const path=decodeURIComponent(uri.pathname);
                if(path.startsWith('/') && path.length<=4096 && !path.includes('\0')) {
                    s.cwd=path;
                    if(active===id) { $('file-path').value=path; browse(s,path); }
                }
            }
        } catch {}
        return true;
    });
    select(id); applyTheme(); poll(s);
}
async function browse(session,path) {
    if(!session || active!==session.id) return;
    const seq=++session.browseSeq;
    $('files').replaceChildren();
    $('file-status').textContent='Loading…';
    // Allow at most one native listing per session; only the newest queued request runs.
    if(session.browsePending) await session.browsePending.catch(()=>{});
    if(active!==session.id||session.browseSeq!==seq) return;
    const request=native('listFiles',{id:session.id,path});
    session.browsePending=request;
    try {
        const result=await request;
        if(active!==session.id||session.browseSeq!==seq) return;
        session.cwd=result.cwd; $('file-path').value=result.cwd;
        const list=$('files'); list.replaceChildren();
        const up=document.createElement('li'), parent=document.createElement('button');
        parent.textContent='↑ Parent'; parent.addEventListener('click',()=>browse(session,result.cwd.replace(/\/$/,'')+'/..'));
        up.append(parent);list.append(up);
        for(const entry of result.entries) {
            const item=document.createElement('li');
            if(entry.directory) {
                const button=document.createElement('button');
                button.textContent='[DIR] '+entry.name;
                button.addEventListener('click',()=>browse(session,result.cwd.replace(/\/$/,'')+'/'+entry.name));
                item.append(button);
            } else item.textContent=entry.name+' · '+size(entry.size);
            list.append(item);
        }
        $('file-status').textContent=result.limited?'Showing first 500 entries':result.entries.length+' entries';
    } catch(error) { if(active===session.id&&session.browseSeq===seq) $('file-status').textContent=error.message; }
    finally { if(session.browsePending===request) session.browsePending=null; }
}
$('connect-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if(connecting||sessions.size>=4) { status('At most four terminal sessions.');return; }
    connecting=true;$('connect').disabled=true;status('Connecting to Termux…');
    const password=$('password').value;
    $('password').value='';
    try {
        const result=await native('connect',{user:$('user').value.trim(),password,hostKey:$('host-key').value.trim(),cols:80,rows:24});
        try { createSession(result.id); }
        catch(error) { await native('disconnect',{id:result.id}); throw error; }
        status('Connected to Termux on this device.');
    } catch(error) { status(error.message); }
    finally { connecting=false;$('connect').disabled=false; }
});
$('open-termux').addEventListener('click',()=>native('openTermux').catch(e=>status(e.message)));
$('close-tab').addEventListener('click',()=>closeSession(sessions.get(active)));
$('files-form').addEventListener('submit',e=>{e.preventDefault();browse(sessions.get(active),$('file-path').value);});
$('keys').addEventListener('click',e=>{const key=e.target.closest('button')?.dataset.key;if(keyMap[key]){const s=sessions.get(active);send(s,keyMap[key]);s?.term.focus();}});
$('fullscreen').addEventListener('click',async()=>{
    try { if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch {status('Fullscreen is unavailable in this Android WebView.');}
});
$('theme').addEventListener('change',applyTheme);
new ResizeObserver(()=>resize(sessions.get(active))).observe($('terminals'));
async function metrics() {
    try {
        const d=await native('telemetry');
        const now=Date.now();
        let rx='Unavailable',tx='Unavailable';
        if(lastNetwork && now>lastNetwork.time && finite(d.rxBytes)&&finite(d.txBytes)&&d.rxBytes>=lastNetwork.rx&&d.txBytes>=lastNetwork.tx){
            rx=((d.rxBytes-lastNetwork.rx)/((now-lastNetwork.time)/1000)/1024).toFixed(1)+' KiB/s';
            tx=((d.txBytes-lastNetwork.tx)/((now-lastNetwork.time)/1000)/1024).toFixed(1)+' KiB/s';
        }
        if(finite(d.rxBytes)&&finite(d.txBytes))lastNetwork={time:now,rx:d.rxBytes,tx:d.txBytes};
        const rows=[['Android',d.android||'Unknown'],['Architecture',d.abi||'Unknown'],['Logical CPUs',d.processors||'Unknown'],['RAM available',size(d.availableRam)],['RAM total',size(d.totalRam)],['Battery',finite(d.battery)?Math.round(d.battery)+'%':'Unavailable'],['Battery temperature',finite(d.batteryCelsius)?d.batteryCelsius.toFixed(1)+' °C':'Unavailable'],['Network RX',rx],['Network TX',tx]];
        $('metrics').replaceChildren(...rows.flatMap(([k,v])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v;return [dt,dd];}));
    } catch { $('metrics').textContent='Native telemetry unavailable'; }
}
setInterval(()=>{$('clock').textContent=new Date().toLocaleTimeString();},1000);
$('clock').textContent=new Date().toLocaleTimeString();
fetch('vendor/themes.json').then(r=>{if(!r.ok)throw Error('theme unavailable');return r.json();}).then(data=>{
    themes=data; const preferred=localStorage.getItem('edex-theme');if(Object.hasOwn(data,preferred))$('theme').value=preferred;
    applyTheme();
}).catch(()=>{});
metrics();setInterval(metrics,2000);
