const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/src/main/assets/userscript.js','utf8');
function setup(reduce=false) {
    const values = new Map([['--kc-bg','#000000'],['--kc-text','#ffffff']]);
    let clock=0, id=0;
    const frames=new Map();
    const context=vm.createContext({
        window:{matchMedia:()=>({matches:reduce})},document:{hidden:false},
        performance:{now:()=>clock},
        getComputedStyle:()=>({getPropertyValue:key=>values.get(key)||''}),
        requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},
        cancelAnimationFrame:id=>frames.delete(id)
    });
    vm.runInContext(source.slice(source.indexOf('let themeTransitionFrame ='),source.indexOf('function playUiSound(')),context);
    const root={style:{setProperty:(k,v)=>values.set(k,v)}};
    return {context,root,values,frames,step:t=>{clock=t;const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(t));}};
}
test('colors blend over time and end at the exact chosen palette',()=>{
    const h=setup();h.context.animateThemeColors(h.root,{'--kc-bg':'#ffffff'},true);
    assert.equal(h.values.get('--kc-bg'),'#000000');
    h.step(260);assert.equal(h.values.get('--kc-bg'),'rgba(128,128,128,1.0000)');
    h.step(520);assert.equal(h.values.get('--kc-bg'),'#ffffff');assert.equal(h.frames.size,0);
});
test('rapid theme changes cancel old frames and start from the current color',()=>{
    const h=setup();h.context.animateThemeColors(h.root,{'--kc-bg':'#ffffff'},true);h.step(260);
    h.context.animateThemeColors(h.root,{'--kc-bg':'#000000'},true);
    assert.equal(h.frames.size,1);h.step(780);assert.equal(h.values.get('--kc-bg'),'#000000');
});
test('reduced motion and initialization apply immediately',()=>{
    for(const reduce of [true,false]) {
        const h=setup(reduce);h.context.animateThemeColors(h.root,{'--kc-bg':'#abcdef'},reduce);
        assert.equal(h.values.get('--kc-bg'),'#abcdef');assert.equal(h.frames.size,0);
    }
});
