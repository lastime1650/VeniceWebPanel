/** Contemporary apartment edges. The line is surveyed. Material and bay
 * spacing are inferred where road imagery or the mapped tags leave a gap. */
import * as THREE from 'three';
import { pbrMaterial } from '../../render/realism';
import { Patch, Rods, type H, type V } from './estateGardenKit';

const makePalette=()=>{
  function p(name:Parameters<typeof pbrMaterial>[0],span:number,tint:number,scale=.63){
    const m=pbrMaterial(name,span,{normalScale:scale,tint});
    m.vertexColors=true;
    m.side=THREE.DoubleSide;
    return m;
  }
  const metal=(color:number)=>new THREE.MeshStandardMaterial({color,metalness:.42,roughness:.56});
  const leaf=new THREE.TextureLoader().load('/textures/plants/leaf-atlas-broad.webp');
  leaf.colorSpace=THREE.SRGBColorSpace;
  leaf.anisotropy=4;
  return {
    brick:p('brick',1.94,0xc47b65),
    cement:p('wallConcrete',3.05,0xe5dfd1),
    cap:p('granite',1.37,0xd8d5ce),
    stone:p('stoneClad',1.45,0xb5af9b,.82),
    black:metal(0x454e4e),silver:metal(0xb1b8b8),white:metal(0xf7f5ea),
    gold:metal(0xbf9352),blue:metal(0x477ca0),
    leaves:new THREE.MeshStandardMaterial({map:leaf,side:THREE.DoubleSide,vertexColors:true,
      alphaTest:.35,alphaToCoverage:true,roughness:.86})
  };
};
let palette:ReturnType<typeof makePalette>|undefined;
type Profile={x:number;z:number;u:number;v:number;w:number;h:number;form:number;seed:number};

class Hedge{
  private xyz:number[]=[];
  private uv:number[]=[];
  private rgb:number[]=[];
  add(a:V,b:V,c:V,d:V,shade:number,side:number){
    for(const [point,s,t]of [[a,0,0],[b,1,0],[c,1,1],[c,1,1],[d,0,1],[a,0,0]] as [V,number,number][]){
      this.xyz.push(...point);
      this.uv.push((side+.01+.98*s)/2,.01+.98*t);
      const value=shade*(t?.83:.34);
      this.rgb.push(value*.6,value*.81,value*.38);
    }
  }
  put(g:THREE.Group,mat:THREE.Material){
    if(!this.xyz.length)return;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    geo.computeVertexNormals();
    const m=new THREE.Mesh(geo,mat);
    m.receiveShadow=m.castShadow=true;
    m.name='estate-boundary-hedge';
    g.add(m);
  }
}

export class BoundaryProfiles{
  private brick=new Patch();
  private cement=new Patch();
  private cap=new Patch();
  private stone=new Patch();
  private dark=new Rods();
  private silver=new Rods();
  private white=new Rods();
  private gold=new Rods();
  private blue=new Rods();
  private leaves=new Hedge();
  private joints=new Set<string>();

  constructor(){
    // Use dominant face projection so long east-west walls keep their grain
    // and the top of the coping does not collapse to a single texture row.
    this.brick.rockAngle=this.cement.rockAngle=this.cap.rockAngle=this.stone.rockAngle=0;
  }

  fill(p:Profile,H:H){
    const {x,z,u,v,w,h,form}=p;
    const L=Math.hypot(u-x,v-z);
    if(L<.03)return;
    const dx=(u-x)/L,dz=(v-z)/L;
    let seed=(Math.round(x*151.33+z*31.37)^p.seed);
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)|0)>>>0)/4294967296;
    const y0=H(x,z),y1=H(u,v);
    const at=(s:number,r:number,y:number):V=>[x+dx*s-dz*r,y0+(y1-y0)*s/L+y,z+dz*s+dx*r];

    // Sloped courses use common end planes, including at the 200 m seams.
    const body=(m:Patch,a:number,b:number,lo:number,hi:number,r:number)=>{
      if(b-a<.002||hi<=lo)return;
      const A=at(a,r,lo),B=at(b,r,lo),C=at(b,-r,lo),D=at(a,-r,lo);
      const E=at(a,r,hi),F=at(b,r,hi),G=at(b,-r,hi),I=at(a,-r,hi);
      m.quad(A,B,F,E);m.quad(B,C,G,F);m.quad(C,D,I,G);m.quad(D,A,E,I);
      m.quad(E,F,G,I);m.quad(A,D,C,B);
    };
    const post=(s:number,base:number,top:number,r:number,poles:Rods)=>{
      const key=Math.round((x+s*dx)*100)+','+Math.round((z+s*dz)*100);
      if(this.joints.has(key))return;
      this.joints.add(key);
      poles.add(at(s,0,base),at(s,0,top),r);
    };
    if(form===27||form===28){
      // Gocheok, B002 #20095. The lower concrete plinth follows grade.
      // Offline stations determine the lengths of alternating masonry panels.
      const masonry=form===27;
      this.cement.tint=[.7,.699,.68];
      this.brick.tint=[1.29,1.15,1.06];
      this.cap.tint=[.83,.8,.737];
      body(this.cement,0,L,-.48,.415,.152);
      body(this.cap,0,L,.415,.45,.164);
      const shoulder=masonry?h-.065:.865;
      body(this.brick,0,L,.45,shoulder,masonry?.136:.117);
      this.brick.tint=[1.08,.93,.86];
      body(this.brick,0,L,shoulder,shoulder+.063,masonry?.148:.136);
      if(!masonry){
        const bottom=.971,top=h-.263;
        for(const y of [bottom,top])this.dark.add(at(0,0,y),at(L,0,y),.021);
        const bars=Math.max(1,Math.round(L/.136));
        for(let i=0;i<bars;i++){
          const s=(i+.5)*L/bars;
          this.dark.add(at(s,0,.926),at(s,0,top+.105),.014);
          this.dark.add(at(s,0,top+.067),at(s,0,top+.108),.024);
        }
        const braces=Math.max(1,Math.ceil(L/1.38));
        for(let i=0;i<=braces;i++)post(L*i/braces,.928,top+.032,.026,this.dark);
      }
      return;
    }
    if(form===8){
      const count=Math.ceil(L/.25);
      for(let j=0;j<count;j++){
        const s=L*(j+.5)/count,ht=h*(.93+.12*rand());
        for(let a=0;a<7;a++){
          const norm=2*rand()-1;
          const r=norm*w*.87,half=.165+.14*rand(),t=(rand()-.5)*.34;
          const left=Math.max(.002,s-half),right=Math.min(L-.002,s+half);
          const dest=r*.68+t*.22;
          this.leaves.add(at(left,r,-.54),at(right,r,-.54),at(right,dest,ht),
            at(left,dest,ht*.95),.83+.27*rand(),a%2);
        }
      }
      return;
    }
    if(form>=15){
      // Profiles read from both directions of the documented residential
      // streets. Their ordering matches boundary-verge.py, in map metres.
      const tall=form===18||form===19||form===21||form===22||form===23||form===25||form===26;
      const warm=form===15||form===20;
      const ledge=tall?h:form===15?.39:form===16?.17:form===17?.61:form===24?.14:.26;
      const top=tall?h+(form===19?1.58:form===21?.57:form===23?.74:form===25?1.24:.96):h;
      const face=warm?this.brick:form===21||form===22?this.cap:this.cement;
      face.tint=warm?[1.41,1.49,1.49]:form===19?[.59,.63,.65]:form===18?[1.17,1.11,1.07]:[.86,.86,.84];
      body(face,0,L,-.58,ledge-.043,w*.71);
      this.cap.tint=[.94,.94,.89];
      body(this.cap,0,L,ledge-.045,ledge,w*.91);
      if(form===19||form===15){
        // Vinyl-coated chainlink on the uphill side of Tongil-ro 48-gil;
        // wider diamond lattice in the low brick return on Godeok-ro 62-gil.
        const fine=form===19,metal=fine?this.dark:this.silver;
        const low=ledge+.041,high=top-.04;
        const inset=fine?0:Math.min(.21,L*.17);
        if(fine){
          post(0,ledge-.08,top,.039,metal);
          post(L,ledge-.08,top,.039,metal);
          for(let sign=-1;sign<=1;sign+=2){
            const v=sign*w*.72;
            this.dark.add(at(0,v,ledge*.47),at(L,v,ledge*.47),.01);
            this.dark.add(at(0,v,0),at(0,v,ledge),.011);
            for(const f of [.29,.72])this.dark.add(at(L*.54,v,ledge*f),at(L*.54,v+sign*.008,ledge*f),.023);
          }
        }else for(const s of [0,L-inset])body(this.brick,s,s+inset,ledge-.04,top+.02,w*.86);
        for(const y of [low,high])metal.add(at(inset,0,y),at(L-inset,0,y),fine?.024:.017);
        const dy=high-low;
        for(let s=inset-dy;s<L-inset;s+=fine?.185:.25){
          const a=Math.max(inset,s),b=Math.min(L-inset,s+dy);
          if(b<=a+.012)continue;
          metal.add(at(a,.004,low+a-s),at(b,.004,low+b-s),fine?.004:.011);
          metal.add(at(a,-.004,high-a+s),at(b,-.004,high-b+s),fine?.004:.011);
        }
        return;
      }
      if(form===18||form===21||form===22||form===25||form===26){
        // Band courses on the pale masonry. The long screened vents are
        // visible on the Shindonga River Park face, below the first reveal.
        const vent=form===18,rows=Math.max(1,Math.round(ledge/(vent?.43:form===26?.39:.24)));
        for(let r=0;r<rows;r++){
          const pitch=(ledge+.052)/rows;
          for(let a=0;a<L-.025;){
            const b=Math.min(L,a+(a===0&&r%2?.48:.88));
            const v=.78+rand()*.27;
            this.cap.tint=form===26?[v*1.046,v*.952,v*.78]:[v,v*.991,v*.926];
            body(this.cap,a+.006,b-.006,r*pitch-.11,(r+1)*pitch-.125,w*.8);
            a=b;
          }
        }
        if(vent&&L>.75){
          for(const sign of [-1,1]){
            const d=sign*w*.825;
            for(const y of [.46,.92])this.silver.add(at(.14,d,y),at(L-.14,d,y),.032);
            for(let s=.16;s<L-.15;s+=.084)this.dark.add(at(s,d,.46),at(s,d,.92),.019);
          }
        }
      }
      if(form===24||form===25||form===26){
        // Galhyeon-ro: two dark arched panels. Hoegi-ro: paired slotted
        // pale inserts. Guam-gil: a silver curved guard over a stone return.
        const metal=form===26?this.silver:this.dark;
        const low=ledge+.064,high=top-.071;
        for(const a of [0,L])post(a,ledge-.064,top+.028,.039,metal);
        metal.add(at(0,0,low),at(L,0,low),.023);
        const panels=Math.max(1,Math.round(L/(form===25?.74:1.2)));
        if(form===25)metal.add(at(0,0,high),at(L,0,high),.036);
        this.cap.tint=[1.27,1.32,1.27];
        for(let i=0;i<panels;i++){
          const a=i*L/panels,b=(i+1)*L/panels;
          if(i>0)metal.add(at(a,0,low),at(a,0,high),.021);
          if(form===25){
            const gap=Math.min(.067,(b-a)*.14);
            const lo=a+gap,hi=b-gap;
            for(const y of [low+.056,low+.50,low+.645,high-.202])
              body(this.cap,lo,hi,y,y+.116,.047);
            const ribs=Math.max(1,Math.round((hi-lo)/.064));
            for(let j=0;j<=ribs;j++){
              const s=lo+(hi-lo)*j/ribs;
              this.white.add(at(s,0,low+.16),at(s,0,high-.123),.02);
            }
          }else{
            const curve=(s:number)=>form===24?high-.102+.148*Math.sin(s*Math.PI):
              high-.151+.171*Math.cos(s*Math.PI*2);
            const pieces=Math.max(3,Math.ceil((b-a)/.121));
            for(let j=0;j<pieces;j++){
              const t=j/pieces,u=(j+1)/pieces;
              const s=a+t*(b-a),end=a+u*(b-a);
              metal.add(at(s,0,curve(t)),at(end,0,curve(u)),.023);
              metal.add(at(s,0,low-.03),at(s,0,curve(t)),.012);
              if(form===26)metal.add(at(s,0,curve(t)-.08),at(end,0,curve(u)-.08),.014);
            }
          }
        }
        this.cap.tint=[1,1,1];
        return;
      }
      if(form===23){
        const ledge=.061;
        this.cement.tint=[1.05,1.04,1.01];
        const bars=Math.max(1,Math.round(L/.29));
        for(let j=0;j<bars;j++){
          const a=j*L/bars,b=Math.min(L,a+Math.min(.11,L/bars*.5));
          body(this.cement,a,b,h-.01,top-.065,w*.68);
        }
        body(this.cement,0,L,h,h+.24,w*.73);
        body(this.cap,0,L,top-ledge,top,w*.94);
        return;
      }
      const piers=form===17||form===20||form===21;
      const inset=piers?Math.min(.174,L*.14):0;
      const metal=form===16||form===22?this.white:this.dark;
      if(piers){
        this.cap.tint=form===17?[1.56,1.04,.34]:form===20?[1.22,.81,.69]:[1.11,1.07,.9];
        for(const a of [0,L-inset])body(this.cap,a,a+inset,ledge-.04,top+.07,w*.97);
      }else{
        post(0,ledge-.04,top+.05,.035,metal);
        post(L,ledge-.04,top+.05,.035,metal);
      }
      const lo=ledge+.119,hi=top-.113;
      for(const y of [lo,hi])metal.add(at(inset,0,y),at(L-inset,0,y),.024);
      const bars=Math.max(1,Math.round((L-inset*2)/(form===22?.105:.15)));
      for(let j=0;j<bars;j++){
        const t=inset+(j+.5)*(L-2*inset)/bars;
        metal.add(at(t,0,lo-.04),at(t,0,hi+.104),.014);
        if(form===16||form===18){
          const slot=Math.min(.061,(L-2*inset)/(2*bars));
          const a=at(t-slot,0,hi-.112),b=at(t,0,hi-.217),c=at(t+slot,0,hi-.112);
          metal.add(a,b,.009);metal.add(b,c,.009);
        }
      }
      this.cap.tint=[1,1,1];
      return;
    }
    const polished=form===1||form===2||form===11;
    const wall=form>=3&&form<=7||form===9||form>=12;
    const stone=form===5||form===6||form===7;
    const metal=form===1?this.white:(form===10||form===7||form===12||form===14)?this.silver:this.dark;
    const plinth=wall?h:form===11?.27:polished?.33:.29;
    const top=wall?h+(form===7?.67:.84):h;
    const rails=!wall||form===6||form===7||form===9||form>=12;
    const clad=polished?this.brick:stone?this.stone:this.cement;
    const back=form===7?.69:form===13?.63:.92;
    clad.tint=[back,back*.99,back*.961];
    // 0.475 m is the largest gap to the surveyed triangle mesh over 273k bays.
    body(clad,0,L,-.58,plinth-.045,w*(form===7?.68:polished?.58:.75));
    if(stone){
      // Relief on both sides with recessed mortar. The surveyed 3 m wall at
      // Daechi has visibly staggered ashlar courses below the stainless rail.
      const courses=Math.max(1,Math.round(plinth/(form===7?.39:.53)));
      const pitch=(plinth+.016)/courses;
      for(let k=0;k<courses;k++){
        let a=0;
        while(a<L-.005){
          const b=Math.min(L,a+.55+.66*rand());
          const v=.72+.38*rand();
          const block=form===7?this.cap:this.stone;
          if(form===7){
            // The pale stone wall is punctuated by groups of weathered blocks
            // painted blue-grey and sand; keep the masonry grain visible.
            const m=(a+b)/2,S=(x+dx*m)*.66-(z+dz*m)*.75;
            const phase=Math.sin(.78*S)+Math.sin(.28*S+k*.56)*.36;
            block.tint=k>=2&&k<=5&&phase>.5?[.74*v,1.09*v,1.68*v]:
              k>=1&&k<=4&&phase<-.71?[1.3*v,1.24*v,.81*v]:
              [v*.86,v*.88,v*.84];
            block.rockAngle=.04*rand();
          }else block.tint=[v,v*(.94+.09*rand()),v*(.90+.12*rand())];
          body(block,a+.007,b-.007,k*pitch-.069,(k+1)*pitch-.084,w*(.79+.12*rand()));
          a=b;
        }
      }
    }
    this.cap.tint=[1,1,1];
    this.cap.rockAngle=0;
    body(this.cap,0,L,plinth-.055,plinth,w*.95);
    if(form===13){
      // Dasan-ro 36ga-gil, F0047224 HEIG=4.0. Camera 68 shows paired
      // formwork tie holes, weathered concrete pours and a blue top rail.
      const pieces=Math.max(1,Math.round(L/1.26));
      for(const sign of [-1,1]){
        const face=sign*w*.75;
        for(let k=0;k<3;k++){
          const y=.93+1.01*k;
          this.dark.add(at(0,face,y),at(L,face,y),.011);
        }
        for(let k=0;k<pieces;k++){
          const s=L*k/pieces;
          this.dark.add(at(s,face,0),at(s,face,plinth-.05),.009);
          for(const y of [.43,1.45,2.47,3.48]){
            const p=s+L*.53/pieces;
            this.dark.add(at(p,face,y),at(p,face+sign*.006,y),.029);
          }
        }
      }
      post(0,plinth-.02,plinth+1.05,.039,this.blue);
      post(L,plinth-.02,plinth+1.05,.039,this.blue);
      for(const y of [.25,.61,.99])this.blue.add(at(0,0,plinth+y),at(L,0,plinth+y),.037);
      return;
    }
    if(form===14){
      // Mokdongnam-ro 4-gil. An upright picket fence between stone piers.
      const b=Math.min(.17,L*.18);
      for(const t of [0,L-b]){
        body(this.cap,t,t+b,plinth-.01,top+.11,w*.79);
        body(this.cap,t,t+b,top+.11,top+.16,w*.96);
      }
    }
    if(!rails)return;

    const lower=plinth+.115,upper=top-.092;
    if(upper<=lower)return;
    const inset=polished?Math.min(.29,L*.18):0;
    if(polished&&L>.63){
      const width=Math.min(.285,L*.18);
      for(const a of [0,L-width]){
        this.brick.tint=[1.02,.94,.90];
        body(this.brick,a,a+width,plinth-.007,top-.035,w*.83);
        body(this.cap,a,a+width,top-.04,top+.022,w*.97);
      }
    }else{
      post(0,plinth-.02,top+.035,.036,metal);
      post(L,plinth-.02,top+.035,.036,metal);
    }
    const start=inset,end=L-inset;
    for(const y of [lower,upper]){
      metal.add(at(start,0,y),at(end,0,y),.023);
    }
    const bars=Math.max(1,Math.round((end-start)/(form===1?.147:form===7?.128:.172)));
    for(let i=0;i<bars;i++){
      const s=start+(i+.5)*(end-start)/bars;
      metal.add(at(s,0,lower-.045),at(s,0,upper+.075),form===1?.019:.013);
      if(form===1)this.gold.add(at(s,0,upper+.071),at(s,0,upper+.116),.025);
    }
  }
  put(g:THREE.Group){
    const m=palette??=makePalette();
    this.brick.put(g,'estate-boundary-brick',m.brick,true);
    this.cement.put(g,'estate-boundary-concrete',m.cement,true);
    this.stone.put(g,'estate-boundary-ashlar',m.stone,true);
    this.cap.put(g,'estate-boundary-caps',m.cap);
    this.silver.put(g,'estate-boundary-silver',m.silver);
    this.dark.put(g,'estate-boundary-metal',m.black);
    this.white.put(g,'estate-boundary-white',m.white);
    this.gold.put(g,'estate-boundary-finials',m.gold);
    this.blue.put(g,'estate-boundary-blue',m.blue);
    this.leaves.put(g,m.leaves);
  }
}
