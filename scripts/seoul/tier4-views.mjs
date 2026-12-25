import fs from 'node:fs';
import {views as t3} from './tier3-views.mjs';
const access=JSON.parse(fs.readFileSync('refs/tier4/stations.json','utf8')).exits;
function exit(key,name,ref,h='g2',distance=7.4,side=1.45){
  const {x,z,a}=access.find(o=>o.station===name&&o.ref===String(ref));
  const u=Math.cos(a),v=Math.sin(a);
  return [key,x-u*distance-v*side,h,z-v*distance+u*side,x+u*2,key==='steps'?'g-1.18':'g1.63',z+v*2];
}
function area(key,name,ref,...more){
  const e=exit(key,name,ref);
  return [key,e[1],e[3],[e,...more]];
}
function hub(key,...more){
  const [,x,z,[first]]=t3.find(v=>v[0]===key);return [key,x,z,[first,...more]];
}
export const views=[
 hub('gangnam',exit('exit2','강남',1),exit('side','강남',1,'g4.7',3.8,6.1),
   ['paving',-7778.48,'g2.01',548.94,-7775.81,'g.18',549.47],
   ['drain',-7765.15,'g2.14',538.03,-7763.79,'g.1',537.92],
   ['paint',-7735.95,'g1.91',519.05,-7732.11,'g.06',516.62]),
 ['exit1',-10874,-7493,[exit('exit1','종로3가',14,'g2',5.97,2.23),exit('steps','종로3가',14,'g1.95',1.6,.42)]],
 ['signs',-9972,-7594,[['signs',-9972.04,'g2.13',-7597.84,-9969.97,'g2.16',-7594.22]]],
 ['deck',-6513,-11052,[['deck',-6526,'g23',-11045,-6508,'g5',-11052]]],
 area('exit3','동대입구',6),
 area('exit4','명동',1),
 area('exit5','서대문',4),
 area('exit6','녹사평',2),
 hub('junghwa',exit('exit7','중화',4),['road',-3112,'g2.1',-10948,-3120,'g0',-10958]),
 hub('lotte',exit('exit8','잠실',10)),
 area('exit9','언주',2),
 hub('city',exit('open','시청',5),['post',-12192.9,'g1.84',-7107.4,-12191.79,'g1.02',-7111.53],
 ['bench',-12282.4,'g1.64',-7073.7,-12284.5,'g.62',-7070.32],['bin',-12356.32,'g1.59',-7077.13,-12358.49,'g.61',-7074.44]),
 hub('gwang'),
 hub('yeouido',exit('transfer','여의도',1)),
 hub('hannam'),
 ['nam1',-10757,-5806,[['nam1',-10768.65,49.91,-5828.55,-10756,49.6,-5804],['bore1',-10754.31,48.8,-5799.96,-10734.1,48.8,-5760]]],
 ['nam2',-11033,-4656,[['nam2',-11046.14,35.11,-4638.9,-11031.45,35.95,-4657.8]]],
 ['nam3',-11659,-5868,[['nam3',-11664,32.55,-5889.52,-11658.5,33.48,-5867.8]]],
 ['sound',-6826,-7067,[['sound',-6825,'g3.6',-7068,-6834,'g2.4',-7051]]],
 ['power',-14496,3772,[['power',-14497.67,'g1.79',3767.88,-14496.38,'g.82',3771.52]]],
 hub('b18',['ramp',-7235.36,'g1',1995.87,-7206,-.98,1990.94],['bore',-7201.54,-1.93,1989.75,-7158,-1.75,1982.49]),
 area('return','강남',1)
];
