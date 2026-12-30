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
    assert.deepEqual(Object.keys(JSON.parse(read('mobile/vendor/themes.json'))),
        ['tron','blade','tron-disrupted','cyborg','navy']);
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
