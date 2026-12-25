/** Dimensioned play modules. Individual arrangements remain estimates except
 * where the local street record contains a visible slide or play structure. */
import * as THREE from 'three';
import { Patch,type H,type V } from './estateGardenKit';

export type PlayItem=[number,number,number,number,number,number];
type Packed={xyz:Float32Array;rgb:Float32Array};
const catalog=new Map<number,Packed>();
const up=new THREE.Vector3(0,1,0);
const vector=(p:V)=>new THREE.Vector3(...p);
const gold=0xeda943,cream=0xf4dbb0,navy=0x365879,silver=0x98a1a8,red=0xb64f3d;
const wood=0x9d6742,rubber=0x3e4147,rope=0x97382c;

function template(kind:number){
  let ready=catalog.get(kind);
  if(ready)return ready;
  const xyz:number[]=[],rgb:number[]=[];
  const front=[0x327bbb,0x168886,0x968058,0xed9948][kind%4];
  const accent=[0xecaa38,0x9d4133,0x337668,0x628ab9][kind%4];
  const paint=new THREE.Color(),v=new THREE.Vector3();
  function emit(g:THREE.BufferGeometry,color:number){
    const p=g.getAttribute('position'),n=g.index?.count??p.count;
    paint.setHex(color);
    for(let j=0;j<n;j++){
      v.fromBufferAttribute(p,g.index?.getX(j)??j);
      xyz.push(v.x,v.y,v.z);
      rgb.push(paint.r,paint.g,paint.b);
    }
    g.dispose();
  }
  const strut=(a:V,b:V,r:number,tone:number,rect=false)=>{
    const A=vector(a),B=vector(b),d=B.clone().sub(A),span=d.length();
    if(span<.001)return;
    const m=A.lerp(B,.5);
    const p=rect?new THREE.BoxGeometry(2*r,span,2*r):new THREE.CylinderGeometry(r,r,span,7);
    emit(p.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,d.normalize())).translate(m.x,m.y,m.z),tone);
  };
  const block=(x:number,y:number,z:number,s:number,h:number,w:number,tone:number)=>
    emit(new THREE.BoxGeometry(s,h,w).translate(x,y,z),tone);
  const cap=(x:number,y:number,z:number,r:number,tone:number)=>
    emit(new THREE.SphereGeometry(r,9,6).translate(x,y,z),tone);
  const curve=(a:V[])=>new THREE.CatmullRomCurve3(a.map(vector));
  function hose(c:THREE.CatmullRomCurve3,r:number,tone:number,n=10,k=8){
    emit(new THREE.TubeGeometry(c,n,r,k,false),tone);
  }
  function slide(path:V[],body:number,edge:number,width=.37){
    const c=curve(path),steps=19;
    const points:number[]=[];
    const rails:[V[],V[]]=[[],[]];
    const vertex=(i:number,j:number)=>{
      const p=c.getPoint(i/steps),t=c.getTangent(i/steps);
      const len=Math.hypot(t.x,t.z),s=j/8*2-1;
      return [p.x-t.z/len*width*s,p.y+.174*Math.pow(Math.abs(s),6),p.z+t.x/len*width*s] as V;
    };
    for(let i=0;i<=steps;i++){
      rails[0].push(vertex(i,0));rails[1].push(vertex(i,8));
      if(i<steps)for(let j=0;j<8;j++){
        const a=vertex(i,j),b=vertex(i+1,j),d=vertex(i,j+1),e=vertex(i+1,j+1);
        points.push(...a,...b,...e,...e,...d,...a);
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    emit(geo,body);
    for(const a of rails)hose(curve(a),.041,edge,18);
    const q=c.getPoint(.83);strut([q.x,-.08,q.z],[q.x,q.y,q.z],.071,silver);
  }
  function tunnel(points:V[],a:number,b:number){
    const path=curve(points);
    hose(path,.422,a,28,17);
    for(let i=0;i<=6;i++){
      const q=path.getPoint(i/6);
      const ring=new THREE.TorusGeometry(.429,i===0||i===6?.04:.024,6,17)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),path.getTangent(i/6)));
      emit(ring.translate(q.x,q.y,q.z),b);
      if(i===2||i===4)strut([q.x,-.1,q.z],[q.x,q.y-.33,q.z],.048,silver);
    }
  }
  function stairs(z:number,h:number,long:number){
    const n=7;
    for(let i=0;i<n;i++){
      const s=.59+(i+.5)*long/n,y=h-(i+1)*h/(n+1);
      block(0,y-.04,z+s,1,.08,long/n+.02,i%2?wood:cream);
      for(const x of [-.45,.45]){
        if(i%2===0)strut([x,y-.08,z+s],[x,y+.72,z+s],.024,silver);
      }
    }
    for(const x of [-.45,.45]){
      strut([x,h-.04,z+.48],[x,.035,z+.59+long],.047,navy,true);
      strut([x,h+.78,z+.54],[x,.79,z+.59+long],.036,accent);
      strut([x,.78,z+.59+long],[x,-.09,z+.59+long],.032,silver);
    }
  }
  function platform(h:number,tone:number,roof:number){
    block(0,h-.069,0,1.32,.135,1.35,wood);
    for(const x of [-.58,.58])for(const z of [-.58,.58]){
      strut([x,-.095,z],[x,h+1.27,z],.066,tone,kind===2);
      strut([x,-.05,z],[x,.13,z],.09,rubber);
      cap(x,h+1.27,z,.082,roof);
    }
    if(kind===3){
      const arch=curve([[-.73,h+1.23,0],[-.45,h+1.6,0],[.42,h+1.6,0],[.73,h+1.23,0]]);
      const shape:number[]=[];
      for(let i=0;i<14;i++){
        const a=arch.getPoint(i/14),b=arch.getPoint((i+1)/14);
        shape.push(a.x,a.y,-.7,b.x,b.y,-.7,a.x,a.y,.7,b.x,b.y,-.7,b.x,b.y,.7,a.x,a.y,.7);
      }
      const shell=new THREE.BufferGeometry();
      shell.setAttribute('position',new THREE.Float32BufferAttribute(shape,3));
      emit(shell,roof);
    }else{
      const lid=new THREE.ConeGeometry(1.115,.65,4).rotateY(Math.PI/4).translate(0,h+1.64,0);
      emit(lid,roof);
      block(0,h+1.302,0,1.54,.08,1.54,tone);
      cap(0,h+2.01,0,.084,cream);
    }
  }
  if(kind<=3||kind===9||kind===10){
    const song=kind===9;
    const h=song?1.61:kind===1||kind===10?1.52:1.24;
    const trim=song?0xacafa5:kind===10?0xe4472e:front;
    platform(h,song?0x3e5465:kind===2?wood:cream,trim);
    stairs(0,h,1.69);
    const roof=kind===2?wood:accent;
    for(const s of [-1,1]){
      if(!song&&!(kind===2&&s===1)){
        const side=s;
        for(let j=0;j<5;j++){
          const z=-.41+j*.206;
          strut([side*.59,h,z],[side*.59,h+.74,z],.021,silver);
        }
        strut([side*.59,h+.74,-.56],[side*.59,h+.74,.56],.034,roof);
      }
    }
    if(song){
      // The two ends of the pale open chute and the second deck are also
      // visible from the south in 135. Leave the eastern half open.
      tunnel([[.54,h+.385,0],[1.24,h+.35,-.18],[1.95,1.28,-.72],[2.64,.76,-1.13],[3.32,.59,-1.18]],
             0x2a84be,0x326791);
      const chalk=0xe6dbbd,teal=0x426468;
      for(const x of [-2.06,-1.21])for(const z of [-.48,.48]){
        strut([x,-.129,z],[x,2.84,z],.057,navy);
        cap(x,2.84,z,.074,chalk);
      }
      block(-1.615,1.312,0,1.07,.125,1.141,teal);
      for(let i=0;i<3;i++)block(-.728-i*.183,h-.075*(i+1),0,.198,.073,1.06,chalk);
      for(const z of [-.519,.519]){
        for(let j=0;j<9;j++){
          const x=-.642-j*.169,y=Math.max(1.385,h-.072*j);
          strut([x,y,z],[x,y+.746,z],.022,chalk);
        }
        strut([-.58,h+.737,z],[-1.21,2.13,z],.043,chalk);
        strut([-1.21,2.13,z],[-2.09,2.13,z],.043,chalk);
      }
      block(-1.62,2.789,0,1.269,.153,1.364,teal);
      block(-1.62,2.899,0,1.116,.09,1.206,cream);
      slide([[-2.09,1.377,.04],[-2.52,1.26,-.015],[-2.99,.881,-.429],
        [-3.083,.599,-1.013],[-2.8,.369,-1.526],[-2.237,.239,-1.77],[-1.697,.225,-1.77]],chalk,0xc3ab7d,.428);
      for(const z of [-.58,.58])for(let j=0;j<5;j++){
        const x=-.412+j*.207;
        if(z>0)continue; // stair landing faces south
        strut([x,h,z],[x,h+.817,z],.027,chalk);
      }
      strut([-.56,h+.77,-.58],[.56,h+.77,-.58],.043,navy);
      block(0,h+.135,-.58,1,.263,.064,chalk);
    }else if(kind===10){
      const pipe=curve([[0,h+.35,-.51],[0,h+.31,-1.15],[.26,1.18,-1.86],[.78,.77,-2.38],[1.28,.58,-2.57]]);
      for(let i=0;i<5;i++){
        const seg=new THREE.CatmullRomCurve3(Array.from({length:5},(_,j)=>pipe.getPoint((i+j/4)/5)));
        hose(seg,.422,i%2?0xdf4f30:0x3287cb,7,17);
      }
      strut([.41,-.07,-2.08],[.41,.84,-2.08],.06,silver);
      cap(0,h+2.02,0,.113,gold);
    }else if(kind===1){
      tunnel([[0,h+.35,-.51],[0,h+.31,-1.15],[.26,1.18,-1.86],[.78,.77,-2.38],[1.28,.58,-2.57]],front,cream);
    }else{
      const wing=kind===3?.76:kind===0?-.4:0;
      slide([[0,h,-.56],[0,h-.06,-.98],[wing*.4,.75,-1.65],[wing,.25,-2.22],[wing,.21,-2.69]],kind===2?silver:cream,front);
    }
    if(!song){
      if(kind===2){
        for(let j=0;j<9;j++){
          const x=.67+j*.155;
          block(x,h-.13*j-.03,0,.18,.1,1.06,wood);
          cap(x,h-.13*j+.038,Math.sin(j*2)*.24,.079,j%2?red:gold);
        }
        for(const z of [-.49,.49])strut([.58,h-.14,z],[2,-.13,z],.06,wood,true);
      }else{
        for(let j=0;j<5;j++){
          const x=.63+j*.38;
          strut([x,0,-.56],[x,h+.78-.16*j,-.56],.018,rope);
        }
        for(let j=0;j<5;j++)strut([.63,.25+j*.38,-.56],[2.15,.18+j*.25,-.56],.015,navy);
        strut([2.15,-.1,-.56],[2.15,h+.28,-.56],.061,cream);
        strut([.6,h+.78,-.56],[2.15,h+.13,-.56],.051,front);
      }
    }
  }else if(kind===4){
    for(const x of [-1.43,1.43])for(const z of [-.86,.86])
      strut([x,-.08,z],[x,2.06,0],.06,red);
    strut([-1.57,2.08,0],[1.57,2.08,0],.074,navy);
    for(const c of [-.67,.67]){
      for(const x of [c-.25,c+.25]){
        strut([x,2.06,0],[x,.44,.10],.015,silver);
        cap(x,1.99,0,.049,gold);
      }
      block(c,.45,.1,.56,.09,.255,rubber);
    }
  }else if(kind===11){
    // Four-seat purple rocker at 135. Two parallel beams and loop handles.
    for(const z of [-.428,.428]){
      strut([0,-.114,z],[0,.465,z],.113,navy);
      strut([-1.567,.347,z],[1.567,.556,z],.078,0x7b438e,true);
      for(const s of [-1,1]){
        const y=.541+.092*s;
        block(s*1.382,y,z,.354,.082,.312,0xce344d);
        const x=s*1.131;
        hose(curve([[x,y-.041,z-.117],[x,y+.193,z-.132],[x,y+.245,z],
          [x,y+.193,z+.132],[x,y-.041,z+.117]]),.028,0xa958a3,10);
        emit(new THREE.TorusGeometry(.118,.041,6,11).translate(1.38*s,.174,z),rubber);
      }
    }
    strut([0,.44,-.56],[0,.44,.56],.067,navy);
  }else if(kind===5){
    for(const z of [-.55,.55]){
      strut([0,-.08,z],[0,.56,z],.105,navy);
      strut([-1.54,.34,z],[1.54,.78,z],.079,gold,true);
      for(const s of [-1,1]){
        block(s*1.35,.65+.19*s,z,.34,.074,.31,s<0?navy:red);
        strut([s*1.07,.56+s*.15,z],[s*1.07,.99+s*.15,z],.034,silver);
        strut([s*1.07,1+s*.15,z-.19],[s*1.07,1+s*.15,z+.19],.04,red);
      }
    }
  }else{
    const spring=Array.from({length:37},(_,j):V=>[.126*Math.cos(j*.65),.014*j,.126*Math.sin(j*.65)]);
    hose(curve(spring),.025,navy,44,7);
    block(0,.54,0,.74,.165,.34,front);
    strut([.18,.55,0],[.39,.95,0],.097,accent);
    cap(.41,.927,0,.15,accent);
    strut([.28,.862,-.28],[.28,.862,.28],.028,silver);
  }
  ready={xyz:Float32Array.from(xyz),rgb:Float32Array.from(rgb)};
  catalog.set(kind,ready);
  return ready;
}

let paint:THREE.MeshStandardMaterial|undefined;
export class PlayHardware{
  private body=new Patch();
  add(item:PlayItem,H:H,tone:number){
    const [type,x,z,a,scale]=item,{xyz,rgb}=template(type);
    const c=Math.cos(a),s=Math.sin(a),y=H(x,z)+.148;
    const point=(i:number):V=>{
      const X=x+(xyz[i]*c-xyz[i+2]*s)*scale,Z=z+(xyz[i]*s+xyz[i+2]*c)*scale;
      // Keep the foot embedded at every plan position, then taper the terrain
      // correction with local height so the platform remains level.
      const t=Math.min(1,Math.max(0,xyz[i+1]/.44));
      const grade=t<1?(H(X,Z)+.148-y)*(1-t):0;
      return [X,y+grade+xyz[i+1]*scale,Z];
    };
    for(let k=0;k<xyz.length;k+=9){
      this.body.tint=[rgb[k]*tone,rgb[k+1]*tone,rgb[k+2]*tone];
      this.body.tri(point(k),point(k+3),point(k+6));
    }
  }
  put(g:THREE.Group){
    const m=paint??=new THREE.MeshStandardMaterial({roughness:.58,metalness:.09,side:THREE.DoubleSide,vertexColors:true});
    this.body.put(g,'estate-play-equipment',m,true);
  }
}
export function playEnvelope(kind:number){
  const {xyz}=template(kind);
  let r=0,lo=0,hi=0;
  for(let i=0;i<xyz.length;i+=3){
    r=Math.max(r,Math.hypot(xyz[i],xyz[i+2]));
    lo=Math.min(lo,xyz[i+1]);hi=Math.max(hi,xyz[i+1]);
  }
  return {r,lo,hi};
}
