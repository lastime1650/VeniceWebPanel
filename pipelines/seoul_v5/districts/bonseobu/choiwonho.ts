// 서오릉로 45. Local observation 66 (2026-08-18), frames 194, 239,
// 213-t30 and 149. The opposite wing of NGII_1841 already has surveys.
import { frame, pane, plaster, xyz, type Ground, type Site, type SurveyMesh, type Face } from './surfaces';

const stone=0xd2d2d4,grey=0x949c9f,light=0xe1e7e7,shadow=0x4f585b;

function casement(m:SurveyMesh,f:Face,u:number,y:number,w:number,h:number) {
  const a=u-w/2,c=u+w/2;
  m.box(f,frame,shadow,a-.084,c+.084,y-.075,y+h+.068,.004,.075);
  m.box(f,pane,0x8da9ae,a,c,y,y+h,.074,.09);
  m.box(f,frame,light,a-.094,c+.094,y-.128,y-.054,.01,.191);
  m.box(f,frame,grey,a-.09,c+.09,y+h+.013,y+h+.086,.005,.156);
  for(const x of [a,c])m.box(f,frame,light,x-.032,x+.032,y-.03,y+h+.017,.064,.136);
  m.box(f,frame,light,a+.029,c-.029,y+h*.30,y+h*.30+.055,.083,.114);
  m.box(f,frame,light,u-.027,u+.027,y,y+h*.30,.082,.115);
}

// Measurements in wall-local metres from the 193.79 and 148.98 degree
// views. Projection residuals, covered shop names and the extent of the
// apparent entrance recess are documented in the regional review.
const darkReveal=0x413b34,alloyTrim=0xb7bfbe;
const granite=0xbfc0b9, plinth=0x9d9c98, border=0x88918c, enamel=0xd6dad7;
const bronze=0x71635c, charcoal=0x343e41;

function datum(b:Site,H:Ground,f:Face,u:number) {
  const p=xyz(f,u,0,.12);
  return Math.max(b.base,H(p[0],p[2])+.24);
}

function stoneBase(m:SurveyMesh,f:Face,a:number,c:number,lo:number,hi:number,depth:number) {
  m.box(f,plaster,plinth,a,c,lo,hi,-.013,depth-.024);
  const n=Math.max(1,Math.round((c-a)/1.26)),w=(c-a)/n;
  for(let i=0;i<n;i++) {
    m.box(f,plaster,granite,a+w*i+.009,a+w*(i+1)-.009,lo+.014,hi-.026,depth-.029,depth);
  }
  m.box(f,frame,border,a+.005,c-.005,hi-.031,hi+.036,depth-.046,depth+.042);
}

// First floor glazing of the north wing is separated from the street by a
// raised granite base. The wall angle changes at the park-side corner. The
// planting bed outside is another asset and is deliberately not drawn here.
function cornerBase(b:Site,m:SurveyMesh,H:Ground,f:Face,side:boolean,step:number) {
  const w=f.length,y=b.base,count=side?8:6,pitch=w/count,band=y+step-.43;
  m.box(f,plaster,stone,.003,w-.003,y-.18,band+.019,-.034,.043);
  m.box(f,frame,border,.019,w-.019,band-.087,band+.028,.037,.12);
  for(let i=0;i<count;i++){
    const a=i*pitch,c=a+pitch,mid=(a+c)/2;
    const base=datum(b,H,f,mid);
    const sill=base+(side ? .84 : .95);
    const head=band-(side ? .84 : .69);
    if(head-sill<.72)continue;
    stoneBase(m,f,a+.006,c-.006,y-.19,sill,.113);
    const left=a+.25,right=c-.25;
    const glass=side ? 0x405a64 : 0x39565c;
    m.box(f,frame,charcoal,left-.08,right+.08,sill+.047,head+.046,.026,.059);
    m.box(f,pane,glass,left,right,sill+.122,head-.021,.052,.076);
    for(const u of [left,mid,right])m.box(f,frame,enamel,u-.032,u+.032,sill+.093,head,.068,.121);
    m.box(f,frame,enamel,left-.043,right+.043,head-.418,head-.379,.066,.114);
    // Lower glazing has a narrow blue strip at eye level. No pixels or
    // unreadable text from the hospital's sign are reproduced on the strip.
    if(!side){
      m.box(f,plaster,0x487594,left+.056,right-.056,sill+.69,sill+.99,.077,.091);
      m.box(f,frame,light,left+.043,right-.043,sill+.674,sill+.707,.087,.098);
    }
    // Glazed blocks alternate with casements on the ground and first floor.
    if(!side&&i<count-1) {
      m.box(f,pane,0x66828a,c-.172,c+.172,sill+.09,head-.03,.042,.074);
      for(let j=0;j<=2;j++) {
        const x=c-.17+j*.17;
        m.box(f,frame,grey,x-.009,x+.009,sill+.083,head-.024,.073,.093);
      }
      for(let t=sill+.23;t<head-.04;t+=.18)m.box(f,frame,grey,c-.18,c+.18,t-.008,t+.008,.072,.094);
    }
    m.box(f,frame,border,left-.078,right+.078,head+.068,head+.128,.019,.148);
    m.box(f,frame,grey,a+.009,c-.009,band-.372,band-.351,.036,.055);
    if(i>0)m.box(f,frame,grey,a-.012,a+.012,head+.141,band-.103,.035,.059);
  }
}

// Observed bronze return and dark double glazing, near 8.75 .. 12.46m
// along edge 2. Preserve the source footprint and the host collision line.
// Wall relief sits outside that line, deepest at the middle of the leaf pair.
function vestibule(b:Site,m:SurveyMesh,H:Ground,f:Face) {
  const a=8.74,c=12.48,mid=(a+c)/2,base=datum(b,H,f,mid),high=base+3.36;
  m.box(f,plaster,bronze,a-.39,c+.39,b.base-.16,high+.42,-.019,.032);
  m.box(f,pane,0x253338,a+.06,c-.06,base+.022,high-.056,.031,.052);
  // Portal, lintel, jambs, transom and side lights. The apparent depth of
  // each return is estimated from its visible side-face width in the photo.
  for(const u of [a,c]){
    m.box(f,plaster,0x867769,u-.177,u+.177,b.base-.12,high+.36,.018,.354);
    for(const v of [.61,1.19,1.78,2.37,2.96])m.box(f,frame,bronze,u-.179,u+.179,base+v,base+v+.019,.341,.359);
  }
  m.box(f,frame,bronze,a-.202,c+.202,high-.043,high+.266,.013,.367);
  m.box(f,frame,light,a-.274,c+.274,high+.26,high+.318,.032,.384);
  m.box(f,frame,darkReveal,a+.185,c-.185,high-.104,high-.033,.048,.331);
  for(const u of [a+.238,mid-1.03,mid,mid+1.03,c-.238]){
    m.box(f,frame,alloyTrim,u-.031,u+.031,base+.024,high-.112,.042,.098);
  }
  m.box(f,frame,alloyTrim,a+.24,c-.24,base+2.29,base+2.386,.046,.099);
  m.box(f,frame,0x596466,a+.19,c-.19,base+.025,base+.106,.046,.121);
  for(const dir of [-1,1]) {
    const u=mid+.107*dir;
    m.box(f,frame,light,u-.02,u+.02,base+.818,base+1.463,.131,.174);
    for(const y of [base+.856,base+1.416])m.box(f,frame,grey,u-.018,u+.018,y,y+.028,.049,.138);
  }
  m.box(f,frame,0xaeb7b7,a+.22,c-.22,base+1.14,base+1.203,.056,.062);
}

function southFront(b:Site,m:SurveyMesh,H:Ground) {
  const f=b.foot.faces[2],w=f.length,base=datum(b,H,f,10.61),cap=b.base+5.03;
  m.box(f,plaster,stone,.009,w-.009,b.base-.22,cap,-.024,.024);
  m.box(f,frame,border,.021,w-.021,cap-.071,cap+.024,.014,.175);
  for(const [a,c,lower,upper] of [
    [.085,4.08,0x4c6995,0x809e92],
    [4.43,7.27,0xb5c655,0xa8b497],
    [13.51,16.08,0xa6a097,0xb3b9b3],
    [16.32,19.69,0x757eaa,0xb9c878],
    [20.04,w-.28,0x5c7477,0xa2b0ad],
  ]) {
    const sill=base+.93;
    stoneBase(m,f,a-.04,c+.04,b.base-.228,sill,.12);
    m.box(f,frame,enamel,a-.018,c+.018,sill+.041,cap-.281,.019,.092);
    m.box(f,pane,0x587379,a+.038,c-.038,sill+.106,cap-.346,.081,.109);
    m.box(f,plaster,lower,a+.092,c-.091,sill+.131,base+2.864,.101,.128);
    m.box(f,plaster,upper,a+.097,c-.096,base+3.041,cap-.454,.097,.132);
    m.box(f,frame,light,a+.018,c-.018,base+2.941,base+3.023,.082,.153);
    m.box(f,frame,grey,a-.008,c+.008,cap-.31,cap-.19,.05,.171);
  }
  vestibule(b,m,H,f);
  f.clear=false;
}

export function choiwonho(b:Site,m:SurveyMesh,H:Ground) {
  // Keep all non-surveyed rear wings in the original host.
  const y=b.base,step=(b.top-y-1.38)/8;
  for(const n of [0,9]) {
    const f=b.foot.faces[n],w=f.length;
    if(!f.clear)continue;
    const count=n===0?6:8;
    cornerBase(b,m,H,f,n===9,step);
    m.box(f,plaster,stone,.002,w-.002,y+step-.48,b.top+.003,-.035,.039);
    // Stone joint spacing inferred from the 213 degree upper corner view.
    for(let j=1;j<count*2;j++) {
      const x=w*j/(count*2);
      m.box(f,frame,grey,x-.012,x+.012,y+step-.47,b.top-.035,.035,.049);
    }
    for(let row=1;row<8;row++) {
      const slab=y+step*row;
      for(const q of [0,.25,.5,.75]) {
        const v=slab+q*step;
        m.box(f,frame,grey,.015,w-.015,v-.014,v+.014,.033,.052);
      }
      if(row===2)m.box(f,frame,grey,.008,w-.008,slab-.07,slab+.058,-.017,.219);
      if(row===7) {
        m.box(f,pane,0x899fa9,.61,w-.61,slab+1.01,slab+2.99,.045,.067);
        for(let j=0;j<=count*2;j++) {
          const x=.61+(w-1.22)*j/(count*2);
          m.box(f,frame,light,x-.031,x+.031,slab+.94,slab+3.01,.04,.103);
        }
        m.box(f,frame,grey,.58,w-.58,slab+.901,slab+1.004,.021,.163);
      } else {
        for(let j=0;j<count;j++) {
          const u=(j+.5)*w/count;
          casement(m,f,u,slab+1.05,1.44,1.84);
          if(n===0&&row===1&&j<count-1) {
            const x=u+w/(count*2);
            m.box(f,pane,0x758f96,x-.49,x+.49,slab+1.05,slab+2.89,.041,.064);
            for(let k=-2;k<=2;k++)m.box(f,frame,light,x+k*.19-.01,x+k*.19+.01,slab+1.05,slab+2.89,.06,.085);
            for(let k=1;k<9;k++)m.box(f,frame,light,x-.49,x+.49,slab+1.05+k*.2,slab+1.068+k*.2,.06,.084);
          }
        }
      }
    }
    m.box(f,frame,0xb7bfc2,.014,w-.014,b.top-.205,b.top+.062,-.093,.31);
    f.clear=false;
  }
  // The recessed blue glazed stair/elevator bay is bounded by NGII returns.
  const f=b.foot.faces[1],w=f.length;
  stoneBase(m,f,.037,w-.037,y-.18,y+.76,.122);
  m.box(f,frame,shadow,.132,w-.132,y+2.983,y+3.056,.044,.167);
  m.box(f,pane,0x608a9f,.15,w-.15,y+.42,b.top-.385,.005,.059);
  for(let j=0;j<=4;j++) {
    const u=.15+(w-.30)*j/4;
    m.box(f,frame,shadow,u-.043,u+.043,y+.38,b.top-.314,.04,.139);
  }
  for(let j=0;j<=16;j++) {
    const v=y+.48+j*(b.top-y-.88)/16;
    m.box(f,frame,shadow,.13,w-.13,v-.033,v+.032,.047,.147);
  }
  m.box(f,frame,light,.008,w-.008,b.top-.257,b.top+.071,-.019,.307);
  f.clear=false;
  southFront(b,m,H);
  for(const prop of ['front','corner'] as const)if([0,1,2,9].includes(b.foot[prop]?.face??-1)) b.foot[prop]=null;
}
