const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

test('mobile preparation ships real offline xterm, fit addon and five original themes',()=>{
    cp.execFileSync(process.execPath,[path.join(root,'scripts/prepare-mobile.js')]);
    for(const name of ['xterm.js','xterm.css','addon-fit.js','themes.json','xterm-LICENSE','addon-fit-LICENSE','keyboard.wav'])
        assert.ok(fs.statSync(path.join(root,'mobile/vendor',name)).size>0);
    const themes=JSON.parse(read('mobile/vendor/themes.json'));
    assert.deepEqual(Object.keys(themes),['tron','blade','tron-disrupted','cyborg','navy']);
    assert.equal(themes.blade.accent,'rgb(204,94,55)');
    for(const theme of Object.values(themes)) assert.match(theme.accent,/^rgb\(\d+,\d+,\d+\)$/);
});
test('native bridge is registered, loopback only, with mandatory known-host verification',()=>{
    const source=read('android/app/src/main/java/com/edex/ui/TermuxPlugin.java');
    const config=read('android/app/src/main/java/com/edex/ui/TermuxConnectionConfig.java');
    assert.match(config,/HOST = "127\.0\.0\.1"/);
    assert.match(config,/PORT = 8022/);
    assert.match(source,/setConfig\("StrictHostKeyChecking", "yes"\)/);
    assert.match(source,/setKnownHosts\(/);
    assert.match(source,/MAX_SESSIONS = 4/);
    assert.match(read('android/app/src/main/java/com/edex/ui/MainActivity.java'),/registerPlugin\(TermuxPlugin.class\)/);
    assert.doesNotMatch(source,/StrictHostKeyChecking", "no"/);
    const app=read('mobile/app.js');
    for(const method of ['connect','read','write','resize','listFiles','disconnect','telemetry','openTermux']){
        assert.match(source,new RegExp('public void '+method+'\\('));
        assert.ok(app.includes("'"+method+"'"),method+' must be wired');
    }
});
test('desktop terminal rejects web origins, absent tokens, wrong tokens and second clients',()=>{
    const {capability,authorize}=require('../src/classes/terminal-auth');
    const token=capability();
    assert.equal(token.length,64);
    assert.notEqual(token,capability());
    function request(origin,supplied){return {origin,req:{url:'/?token='+supplied}};}
    assert.equal(authorize(request('file://',token),token,0),true);
    assert.equal(authorize(request('null',token),token,0),true);
    assert.equal(authorize(request('https://example.com',token),token,0),false);
    assert.equal(authorize(request('file://',''),token,0),false);
    assert.equal(authorize(request('file://','a'.repeat(64)),token,0),false);
    assert.equal(authorize(request('file://',token),token,1),false);
});
test('Android Gradle retains two ABI outputs and contains no stray numeric statements',()=>{
    const gradle=read('android/app/build.gradle');
    assert.match(gradle,/include 'arm64-v8a', 'x86_64'/);
    assert.doesNotMatch(gradle,/^\d+$/m);
    assert.match(read('.github/workflows/build.yml'),/testDebugUnitTest :app:assembleDebug/);
});

test('failed directory change clears entries belonging to another session',async()=>{
    const vm=require('node:vm');
    const elements=new Map();
    const el=id=>{
        if(!elements.has(id)) elements.set(id,{
            children:[],textContent:'',value:'',addEventListener(){},
            replaceChildren(...children){this.children=children;},
            append(child){this.children.push(child);}
        });
        return elements.get(id);
    };
    el('files').children=['previous session entry'];
    let fail;
    const context=vm.createContext({
        window:{Capacitor:{isNativePlatform:()=>true,registerPlugin:()=>({
            listFiles:()=>new Promise((_,reject)=>{fail=reject;}),
            telemetry:()=>Promise.reject(Error('unavailable'))
        })}},
        document:{getElementById:el,createElement:()=>({})},
        ResizeObserver:class{observe(){}},setInterval(){},fetch:()=>Promise.reject(Error('offline'))
    });
    vm.runInContext(read('mobile/app.js'),context);
    const request=vm.runInContext("active='B';browse({id:'B',browseSeq:0},'/missing')",context);
    assert.deepEqual(el('files').children,[]);
    fail(Error('Directory unavailable'));
    await request;
    assert.equal(el('file-status').textContent,'Directory unavailable');
    assert.deepEqual(el('files').children,[]);
});
test('failed desktop capability lookup calls extra terminal tab cleanup',async()=>{
    const vm=require('node:vm');
    const noop=()=>{};
    class Xterm{loadAddon(){}open(){}attachCustomKeyEventHandler(){}focus(){}}
    const element={addEventListener:noop};
    const color=()=>({grayscale(){return this;},mix(){return this;},hex(){return '#000000';}});
    const context=vm.createContext({
        module:{exports:{}},console:{error:noop},
        window:{theme:{terminal:{},colors:{}},settings:{}},
        document:{getElementById:()=>element,querySelectorAll:()=>[],querySelector:()=>element},
        require:id=>{
            if(id==='@xterm/xterm')return {Terminal:Xterm};
            if(id==='electron')return {ipcRenderer:{send:noop,on:noop,invoke:()=>Promise.reject(Error('missing capability'))}};
            if(id==='color')return {default:color};
            return {AttachAddon:class{},FitAddon:class{},LigaturesAddon:class{},WebglAddon:class{}};
        }
    });
    vm.runInContext(read('src/classes/terminal.class.js'),context);
    const {Terminal}=context.module.exports;
    const term=new Terminal({role:'client',port:3001,parentId:'terminal1'});
    let closed=0;
    term.onclose=()=>{closed++;};
    await new Promise(setImmediate);
    assert.equal(closed,1);
    new Terminal({role:'client',port:3000,parentId:'terminal0'});
    await new Promise(setImmediate); // main terminal has no onclose; no unhandled rejection
});
test('tab focus timer cannot reopen a terminal that closed before the timer',()=>{
    const vm=require('node:vm');
    const noop=()=>{};
    const view={innerHTML:''};
    let spawns=0, reply, later;
    const window={term:[],currentTerm:0,audioManager:{folder:{play:noop}},useAppShortcut:noop};
    const context=vm.createContext({
        window,document:{getElementById:()=>view},
        ipc:{send(){spawns++;},once(_,fn){reply=fn;}},
        Terminal:class{constructor(){this.term={dispose:noop};}},
        setTimeout(fn){later=fn;}
    });
    const source=read('src/_renderer.js');
    const begin=source.indexOf('window.focusShellTab = number =>');
    const end=source.indexOf('// Settings editor',begin);
    vm.runInContext(source.slice(begin,end),context);
    window.focusShellTab(1);
    reply(null,'SUCCESS: 3001');
    window.term[1].onclose();
    later();
    assert.equal(window.term[1],undefined);
    assert.equal(spawns,1);
});
test('rapid file browsing sends only the latest queued request',async()=>{
    const vm=require('node:vm');
    const elements=new Map();
    const el=id=>{
        if(!elements.has(id)) elements.set(id,{children:[],textContent:'',value:'',addEventListener(){},
            replaceChildren(...children){this.children=children;},append(child){this.children.push(child);}});
        return elements.get(id);
    };
    const requests=[];
    const context=vm.createContext({
        window:{Capacitor:{isNativePlatform:()=>true,registerPlugin:()=>({
            listFiles:args=>new Promise((resolve,reject)=>requests.push({path:args.path,reject})),
            telemetry:()=>Promise.reject(Error('unavailable'))
        })}},
        document:{getElementById:el,createElement:()=>({})},
        ResizeObserver:class{observe(){}},setInterval(){},fetch:()=>Promise.reject(Error('offline'))
    });
    vm.runInContext(read('mobile/app.js'),context);
    vm.runInContext("active='A';globalThis.session={id:'A',browseSeq:0}",context);
    const first=vm.runInContext("browse(session,'/first')",context);
    const second=vm.runInContext("browse(session,'/middle')",context);
    const third=vm.runInContext("browse(session,'/latest')",context);
    assert.deepEqual(requests.map(r=>r.path),['/first']);
    requests[0].reject(Error('First request timed out'));
    await first; await second;
    await new Promise(setImmediate);
    assert.deepEqual(requests.map(r=>r.path),['/first','/latest']);
    requests[1].reject(Error('Latest request failed'));
    await third;
    assert.equal(el('file-status').textContent,'Latest request failed');
});
test('Android debug APKs explicitly disable Capacitor bridge logging',()=>{
    const config=JSON.parse(read('capacitor.config.json'));
    assert.equal(config.android.loggingBehavior,'none');
});

test('desktop has an accessible app close button that confirms before quitting',()=>{
    const vm=require('node:vm');
    const source=read('src/_renderer.js');
    assert.match(source,/<button[^>]*id="close_app"[^>]*type="button"[^>]*aria-label="Close eDEX-UI"[^>]*>× CLOSE<\/button>/);
    const begin=source.indexOf('// Desktop close button');
    const end=source.indexOf('// Prevent showing menu',begin);
    assert.ok(begin>=0 && end>begin);
    const listeners={};
    let answer=0, quits=0, prompts=0;
    const win={};
    const context=vm.createContext({
        document:{addEventListener:(name,listener)=>{listeners[name]=listener;}},
        remote:{
            getCurrentWindow:()=>win,
            dialog:{showMessageBoxSync(parent,options){
                assert.equal(parent,win);
                assert.equal(options.type,'warning');
                assert.equal(options.defaultId,0);
                assert.equal(options.cancelId,0);
                assert.match(options.detail,/terminal sessions/i);
                assert.equal(options.buttons[0],'Cancel');
                assert.equal(options.buttons[1],'Close eDEX-UI');
                prompts++;
                return answer;
            }},
            app:{quit(){quits++;}}
        }
    });
    vm.runInContext(source.slice(begin,end),context);
    listeners.click({target:{id:'another_button'}});
    assert.equal(prompts,0);
    listeners.click({target:{id:'close_app'}});
    assert.equal(prompts,1);
    assert.equal(quits,0);
    answer=1;
    listeners.click({target:{id:'close_app'}});
    assert.equal(prompts,2);
    assert.equal(quits,1);
});
