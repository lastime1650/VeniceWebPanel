import fs from 'node:fs';
import {applyPosefix,rigOf} from '../rv-pose.mjs';
import {views as prev} from '../tier4-views.mjs';
const hub=(k,...ids)=>{
 const [,x,z,poses]=prev.find(v=>v[0]===k);
 return [k,x,z,poses.filter(a=>a[0]===k||ids.includes(a[0]))];
};
const xy=(lat,lon)=>[(lon-127.115)*111320*Math.cos(37.5025*Math.PI/180),(37.5025-lat)*110574];
function site(k,lat,lon,dx,dz,h=159){
 const [x,z]=xy(lat,lon).map(Math.round);
 return [k,x,z,[[k,x+dx,'g'+h,z+dz,x,'g24',z]]];
}
const top=(k,x,z,h=335)=>[k,x,'g'+h,z+.01,x,'g0',z];
const apt=JSON.parse(fs.readFileSync('refs/tier1/apt.json','utf8'));
export const views=[
 site('helio',37.49773,127.10728,174,204,195),
 ['apt',-2190,-1190,[[...apt[1]],['apt',-1982,'g130',-1008,-2190,'g38',-1240],top('apt-plan',-2190,-1190)]],
 hub('lotte','exit8'),
 site('gangdong',37.55726,127.169,135,163,130),
 site('gwangjin',37.54083,127.07026,-153,185,138),
 hub('sound'),hub('junghwa','road','exit7'),
 site('ddm',37.5795,127.0467,-147,166),
 site('seongbuk',37.6067,127.0279,146,196,143),
 site('nowon',37.64937,127.0637,-184,198,132),
 site('dobong',37.6538,127.0452,-132,213,160),
 site('gangbuk',37.6382,127.0255,164,-154,100),
 site('eunpyeong',37.6155,126.9228,145,188),
 site('sdm',37.55755,126.9375,141,-182,108),
 site('mapo',37.55696,126.92352,-139,142,99),
 site('gangseo',37.5598,126.833,187,165,135),
 site('yangcheon',37.53085,126.8753,195,174),
 site('guro',37.5088,126.8915,134,-162),
 site('geumcheon',37.4798,126.8826,148,196),
 site('gwanak',37.4814,126.9521,-167,138,130),
 site('dongjak',37.50756,126.96012,183,180,174),
 hub('yeouido','transfer'),hub('hannam'),hub('gwang'),hub('city','grove','post','bench'),
 hub('nam1','bore1'),hub('nam3'),hub('gangnam','exit2','paving'),
 hub('b18','ramp','bore'),
 ['return',-2190,-1190,[['return',...apt[1].slice(1)]]]
];
views.find(r=>r[0]==='helio')[3].push(top('helio-plan',-690,555,415));
views.find(r=>r[0]==='b18')[3].push(top('b18-plan',-7170,2010,292));
views.find(r=>r[0]==='city')[3].push(['city-plan',-11930,'g192',-6864,-12109,'g8',-7067]);
export const references={};
function panorama(name,folder,ids) {
  const path='refs/roadview/'+folder;
  const meta=JSON.parse(fs.readFileSync(path+'/meta.json','utf8'));
  const fix=name==='nambu'?applyPosefix('yangjae',meta.id,meta):null;
  const [x,z]=xy(meta.lat,meta.lon);
  const poses=ids.map(id=>{
    const shot=meta.shots.find(s=>s.file==='pan-'+id+'.jpg');
    const key='rv-'+name+'-'+id,yaw=(shot.pan+(fix?.dh||0))*Math.PI/180;
    references[key]={date:meta.photodate.slice(0,10),name:meta.title,file:path+'/'+shot.file,
      pan:shot.pan,fov:shot.fov,tilt:shot.tilt,eye:rigOf(fix),under:name==='nambu'};
    return [key,x,'g2.6',z,x+30*Math.sin(yaw),null,z-30*Math.cos(yaw)];
  });
  views.splice(views.length-1,0,[name,x,z,poses]);
}
panorama('bam','rapid/gangnam/b5eZIEjK4GHwYBEMNF7R4w',['060','104']);
panorama('jagok','rapid/gangnam/xLswQY6i9NDl_b5LKye4dw',['000','149']);
panorama('taebong','rapid/seocho/fcVMUGANtyAkZmr7k1Aerg',['239']);
panorama('naruteo','rapid/seocho/yIxf-oWXsN6rhRu1FDFjUw',['060']);
panorama('seocho','rapid/seocho/ubGJL1lNaNJhCpzjc35_gw',['000']);
panorama('nambu','yangjae/AtJjhS72MIaBlFIOdL8_TA',['060']);

views.splice(views.length-1,0,
 ['res-yard',-2199,-1128,[['res-yard',-2199,'g1.62',-1128,-2180,'g4',-1140]]],
 ['helio-yard',-664,594,[['helio-yard',-664,'g1.62',594,-660,'g3',580]]]
);

export const stages=["helio apt lotte gangdong gwangjin sound junghwa ddm seongbuk nowon dobong gangbuk eunpyeong sdm mapo res-yard helio-yard","gangseo yangcheon guro geumcheon gwanak dongjak yeouido hannam gwang city nam1 nam3 gangnam","b18 bam jagok taebong naruteo seocho nambu return"].map(v=>v.split(" "));
