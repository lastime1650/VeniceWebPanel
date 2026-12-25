// Window schedules use a single dimension table in metres for both GPU and
// CPU. n is a structural bay, not a household or a count from the register.
import type { BuildingFace } from './buildingFaces';
import type { HomeKit } from './residenceTrim';
import { doorWidth, portalHeight } from './residencePlan';

export const section={
  flange:.061, rebate:.015, meeting:.035, cap:.048, returnDepth:.105, drip:.143,
  plinth:.435, grade:.63, threshold:.11, surround:.21, lintel:.16, flashing:.13,
  regular:[.56,2.08,.321,.823], narrow:[.383,1.19,.44,.818],
  small:[.481,1.87,.344,.805], wide:[.653,2.63,.292,.832]
} as const;

export function lowOpening(villa:boolean, period:number, palette:number, j:number, n:number, cw:number, fh:number) {
  const small=n>=3 && (j+palette)%3===0;
  const wide=!small && villa && period>=3 && cw>=3.05;
  const [ratio,max,s,t]=small?section.narrow:!villa?section.small:wide?section.wide:section.regular;
  const w=Math.min(max,ratio*cw);
  return {w,sill:s*fh,head:t*fh,split:wide?.214*w:0};
}

// One stable decision for the whole elevation. The old low-rise shader formerly
// scattered grilles, doors and blank bays independently of the close mesh.
export function hasPiloti(seed:number,period:number,height:number) {
  const k=Math.fround(seed);
  return height>=6.4 && (k*5)%1<.75 && Math.floor(k*2048)%16 < (period>2?16:period===2?9:3);
}

export function lowFrames(f:BuildingFace,base:number,height:number,fh:number,villa:boolean,
  shop:boolean,pilot:boolean,kit:HomeKit) {
  const p=f.residence;
  if(!p||!f.clear||f.length<3.2||!kit.clear(f.length/2,.164,f.length-.12))return;
  const {entries,bays:n,period,palette}=p, cw=f.length/n;
  if(cw<1.97)return;
  const {box,mark}=kit;
  const tone=period<2?0xa29c92:period===4&&palette%2===1?0x50575b:0xd9d9d4;
  const {flange:a,cap,meeting}=section;
  const start=shop||pilot?1:0;
  const floors=Math.min(3,Math.floor(height/fh+.01));
  if(floors<=start)return;
  for(let j=0;j<n;j++){
    const {w,sill,head,split}=lowOpening(villa,period,palette,j,n,cw,fh);
    const u=(j+.5)*cw;
    for(let i=start;i<floors;i++){
      const y=base+i*fh, mid=y+(head+sill)*.5;
      // Same exclusion as the pixel shader below, snapped to the centimetre
      // precision of aHome. Drop the whole sash instead of cutting the glass.
      if(entries.some(e=>{
        const rise=Math.round(e.rise*100)*.01,door=Math.round(e.u*100)*.01;
        const low=i*fh+sill-section.threshold;
        if(rise>section.grade && low<rise+section.plinth)return true;
        return Math.abs(door-u)<doorWidth(f.length,door,false,period>=3)*.5+w*.5+section.surround
          && low<rise+portalHeight(fh,false)+section.lintel && i*fh+head+section.flashing>rise;
      }))continue;
      // The blade of the sill slopes away from the wall. Its drip turns down
      // beyond the jambs. The meeting stile is set back one track.
      box(u,y+sill-.041,.061,w+.184,.055,section.drip,0xaeb0aa,.074);
      box(u,y+sill-.079,.127,w+.178,.026,.017,0x62665f);
      box(u,y+head+cap/2,.04,w+.152,cap,.106,tone);
      for(const s of [-1,1])box(u+s*(w/2+a/2),mid,.043,a,head-sill,section.returnDepth,tone);
      box(u-split,mid,.022,2*meeting,head-sill,.063,tone);
      if(split)box(u+split,mid,.022,2*meeting,head-sill,.063,tone);
      mark('domesticSashes');
    }
  }
  kit.part(base+(start+floors)*fh*.5,32,(floors-start)*fh);
}

// Keep the section dimensions paired with lowOpening(). The first-storey
// setback, flashing, gaskets and brick reveals share the actual wall datum.
const metric=(a:readonly number[])=>'vec4('+a.join(',')+')';
export const LOW_OPENINGS=`
      {
        float level=fy*fh;
        bool villa=st==2.;
        bool parking=villa && top>=6.4 && fract(seed*5.)<.75 && mod(floor(seed*2048.),16.)<(modern?16.:era==2.?9.:3.);
        bool first=fi==0.;
        if(first && parking){
          float pier=clamp(.115*cw,.177,.35);
          float x=min(fx,1.-fx)*cw;
          float lip=fh*.88;
          float under=lip-level;
          float bay=fBand(x,pier,50.)*fBand(level,-.15,lip)*(1.-tiny);
          float column=1.-smoothstep(pier-.027,pier+.011,x);
          float belt=fBand(level,lip,lip+.209);
          col=mix(col,hStone(W,mix(vec3(.456,.441,.412),accent,.55),swatch),column);
          col*=1.-.31*fBand(x,pier-.046,pier)-.18*fBand(level,lip+.184,lip+.219);
          over=vec3(.42,.423,.423);overM=belt;
          reveal=(.37+.46*smoothstep(.0,.7,under))*(.55+.45*smoothstep(pier,pier+.28,x));
          openM=bay;plinthOn=0.;
          rP=vec2(fx*cw,level);rS=vec3(cw,lip,5.8);rK=3.;
        }else{
          bool narrow=nb>=3. && mod(bi+swatch,3.)==0.;
          bool wide=!narrow && villa && modern && cw>=3.05;
          vec4 dim=narrow?${metric(section.narrow)}:!villa?${metric(section.small)}:
                   wide?${metric(section.wide)}:${metric(section.regular)};
          float w=min(cw*dim.x,dim.y);
          float sill=dim.z*fh, head=dim.w*fh;
          float x=abs(fx-.5)*cw;
          float jamb=w*.5-x;
          float join=abs(x-(wide?.214*w:0.));
          hAperture=vec4(.5*(cw-w),sill,.5*(cw+w),head);
          sideTrack=join;
          float h=min(level-sill,head-level);
          float inset=min(jamb,h);
          float depth=min(inset,join-${section.meeting});
          float outer=min(jamb+${section.flange},min(level-sill+.072,head+${section.cap}-level));
          float room=(1.-tiny)*step(0.,fi)*step(fi*fh+head+.102,top)*step(1.97,cw);
          if(entryU>.001){
            float doorHalf=.5*max(1.48,min(2.*min(entryU,L-entryU)-.12,1.76));
            float high=rise+max(2.28,min(2.44,fh-.30))+${section.lintel};
            float bottom=fi*fh+sill-${section.threshold};
            bool blocked=abs((bi+.5)*cw-entryU)<doorHalf+.5*w+${section.surround}
              && bottom<high && fi*fh+head+${section.flashing}>rise;
            if(blocked || (rise>${section.grade} && bottom<rise+${section.plinth}))room=0.;
          }
          float casing=fBand(outer,0.,30.)*room;
          float seal=fBand(depth,0.,${section.rebate});
          vec3 powder=era<2.?vec3(.403,.362,.316):era==4.&&mod(swatch,2.)>.5?
            vec3(.098,.111,.122):vec3(.748,.749,.723);
          powder*=1.-.43*fBand(outer,.0,.013)-.27*fBand(join,.002,.014);
          over=mix(powder,vec3(.022,.029,.03),seal);
          glassM=room*fBand(depth,${section.rebate},32.);
          overM=casing;
          metalM=(1.-glassM)*casing*.46;
          // Cast-in lintel and a dry shadow just below the metal nosing.
          float run=fBand(x,-1.,w*.5+.092)*room;
          float sillEdge=run*fBand(level,sill-.091,sill-.043);
          over=mix(over,vec3(.26,.293,.284),sillEdge);
          overM=max(overM,sillEdge);
          col*=1.-run*.34*fBand(level,sill-.156,sill-.068);
          col*=1.-room*.32*(1.-smoothstep(-.033,.115,abs(outer)));
          reveal=(.48+.52*smoothstep(.0,.195,depth))*(.52+.48*smoothstep(.018,.294,head-level));
          // Small ground grilles follow the opening, not a fixed 20 bars.
          if(first && era<3. && !narrow){
            float gap=w/max(3.,floor(w/.129+.5));
            float d=abs(fract((fx-.5)*cw/gap)-.5)*gap;
            float fine=1.-smoothstep(.017,.068,fwW.x);
            float rail=max(fBand(level,sill+.26,sill+.287),fBand(level,head-.236,head-.209));
            float grille=max((1.-smoothstep(.006,.009+fwW.x*.33,d))*fine,rail)*glassM;
            over=mix(over,vec3(.103,.109,.113),grille);
            overM=max(overM,grille);glassM*=1.-grille;
          }
          rP=vec2(fx*cw,level);rS=vec3(cw,fh,3.5);rK=0.;depthM=.125;
        }
      }
`;
