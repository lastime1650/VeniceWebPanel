// Minimal DOM smoke test for the offline comparison sheet. No network or renderer.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
const base='refs/residence/city';
const text=readFileSync(base+'/locator-review.html','utf8');
const payload=text.split('<script id="payload" type="application/json">')[1].split('</script>')[0];
const {rows,tiles,previous}=JSON.parse(payload);
const source=text.split('<script>')[1].split('</script>')[0];
assert.equal(rows.length,631);assert.equal(previous.length,1);
assert.equal(Object.keys(tiles).length,49);
for(const {key,xy,points} of [...rows,...previous]){
 if(!xy)continue;
 assert(points.split(' ').length>=3);
 if(!key)continue;
 const [x,y,w,h,path]=tiles[key];
 assert(xy[0]>=x&&xy[0]<=x+w&&xy[1]>=y&&xy[1]<=y+h);
 assert(existsSync(resolve(base,path)));
}
class Element {
 children=[]; value='';textContent='';attrs={};
 setAttribute(k,v){this.attrs[k]=v;}
 replaceChildren(...c){this.children=c;}
 append(...c){this.children.push(...c)}
 get firstElementChild(){return this.children[0]}
}
const elements=new Map();
const getElementById=id=>{
 assert(text.includes('id="'+id+'"'));
 if(!elements.has(id))elements.set(id,new Element());
 return elements.get(id);
};
const $=getElementById;
$('payload').textContent=payload;
$('which').value='applied';$('scale').value='300';
for(const id of ['back','removed','outlines'])$(id).checked=true;
const context=vm.createContext({document:{getElementById,createElement:()=>new Element(),createElementNS:()=>new Element()}});
vm.runInContext(source,context);
for(const [s,n]of Object.entries({all:604,applied:221,held:359,retired:27,updated:207,added:14,present:24})){
 $('which').value=s;$('which').oninput();assert.equal($('list').children.length,n);
 if(['held','present'].includes(s))assert($('visual').hidden);
}
$('query').value='신길로 29';$('which').value='applied';$('query').oninput();
assert.equal($('list').children.length,13);
$('list').children[12].onclick();
assert.match($('name').textContent,/113동/);
assert($('map').children.length>5);
$('back').checked=false;$('back').oninput();
assert($('map').children.every(x=>!x.attrs.href));
$('query').value='-6_2#974';$('query').oninput();assert.equal($('list').children.length,1);
assert.match($('name').textContent,/102동/);
$('gu').value='구로구';$('gu').oninput();assert.equal($('list').children.length,0);
console.log('604 register verdicts, 27 hidden rows, 49 sheets, 248 centres, 7 filters, search, toggles OK');
