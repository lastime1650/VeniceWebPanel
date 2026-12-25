import { frame, pane, plaster, xyz, type Face, type Ground, type Site, type SurveyMesh } from './surfaces';

const alloy=0x98a3a4, dark=0x454e50, pale=0xe6e5dc;

function roof(b:Site,m:SurveyMesh,id:number) {
  const y=b.top;
  for(const f of b.foot.faces) {
    const w=f.length;
    if(w<.52)continue;
    m.box(f,plaster,0xcac7bf,.037,w-.037,y-.016,y+.26,-.17,-.015);
    m.box(f,frame,alloy,.018,w-.018,y+.258,y+.335,-.188,.003);
  }
  if(id!==5597)return;
  // Return of the open parapet rail behind the low corner, opposite guide 501.
  for(const n of [0,6]) {
    const f=b.foot.faces[n];
    const a=n===0?.15:f.length*.71,c=n===0?f.length*.45:f.length-.15;
    const count=Math.ceil((c-a)/1.64);
    for(let j=0;j<=count;j++) {
      const u=a+(c-a)*j/count;
      m.box(f,frame,dark,u-.024,u+.024,y+.31,y+1.11,-.295,-.244);
    }
    for(const v of [.67,1.07])m.box(f,frame,dark,a-.038,c+.038,y+v,y+v+.05,-.258,-.221);
  }
}

function upper(b:Site,m:SurveyMesh,f:Face,id:number) {
  const n=Math.max(1,Math.round(f.length/b.fc.fac[2])),w=f.length/n;
  const pitch=b.fc.fac[1],hospital=id===132748,eunkyeong=id===132746;
  for(let row=0;row<b.levels-1;row++) {
    const slab=b.base+4.2+row*pitch;
    const sill=slab+.30*pitch,head=Math.min(b.top-.08,slab+.86*pitch);
    if(head<=sill+.1)continue;
    m.box(f,frame,hospital?pale:alloy,.038,f.length-.038,slab-.042,slab+.043,-.015,.067);
    for(let i=0;i<n;i++) {
      const a=(i+.07)*w,c=(i+.93)*w;
      m.box(f,frame,0xb5b9b4,a-.061,c+.061,sill-.11,sill-.012,-.028,.149);
      m.box(f,frame,dark,a-.018,c+.018,head-.038,head+.01,-.015,.071);
      for(const u of [a,c])m.box(f,frame,alloy,u-.034,u+.034,sill-.001,head-.041,-.025,.079);
      for(const q of [1/3,2/3]) {
        const u=w*(i+q);
        m.box(f,frame,hospital?pale:alloy,u-.023,u+.023,sill,head-.037,-.007,.048);
      }
      if(eunkyeong&&i<=1&&row>=2&&row<=4) {
        // The blue-green window panels are visible at the left of the view.
        // Keep the illegible lettering off the glazing.
        m.box(f,pane,0x81b6bc,a+.058,c-.058,sill+.11,head-.11,.002,.028);
      }
    }
  }
  if(hospital) {
    m.box(f,plaster,0xb6a9ad,.01,1.39,b.base+3.02,b.top+.12,-.018,.09);
    for(let j=0;j<11;j++) {
      const x=.048+.122*j;
      m.box(f,frame,0xb07994,x,x+.064,b.base+3.022,b.top+.125,.072,.231);
    }
    m.box(f,plaster,pale,1.367,1.513,b.base+3.031,b.top+.126,-.02,.159);
    m.box(f,frame,0x654558,-.072,.031,b.base+3.03,b.top+.121,-.072,.239);
    const corner=b.foot.faces[1];
    m.box(corner,plaster,pale,corner.length-.51,corner.length-.01,b.base+3.032,b.top+.131,-.024,.132);
    for(let j=0;j<4;j++){
      const u=corner.length-.12*(j+1);
      m.box(corner,frame,0xb07994,u,u+.062,b.base+3.034,b.top+.136,.104,.203);
    }
  }
  if(eunkyeong) {
    for(const x of [.27,f.length-.27])m.box(f,plaster,pale,x-.17,x+.17,b.base+3.95,b.top,-.02,.162);
  }
}

// Visible colour breaks, not tenant records. Bounds are normalized to the
// two faces by horizontal sightlines in the July 2025 reference. The map UI
// covers the upper shop text. Do not print a substitute name or logo.
const panels:Record<string,[number,number,number,number,number][]>={
  '5597/0':[
    [.06,.32,2.99,3.88,0xe3dfd6],[.35,.50,3.10,3.91,0xb5413f],
    [.53,.785,2.97,3.71,0xb9d0d7],[.806,.94,3.04,3.83,0xc7c5b6],
  ],
  '5597/6':[
    [.036,.16,3.01,3.96,0x453339],[.175,.305,3.02,3.77,0x3c4a57],
    [.33,.48,3.06,3.94,0x4a71a7],[.51,.66,2.99,3.71,0xe0d8c5],
    [.681,.844,3.08,3.8,0x93b3be],[.869,.978,3.01,3.91,0xd9d6ca],
    [.158,.292,4.29,5.68,0x3d3536],[.326,.454,4.31,5.53,0xd3cdbf],
  ],
  '5504/2':[
    [.04,.315,3.03,3.85,0x4e6268],[.33,.56,3.05,3.98,0x8c9892],
    [.58,.79,3.01,3.87,0x354672],[.81,.94,3.02,3.92,0xc8c5b9],
  ],
};
function facing(m:SurveyMesh,f:Face,y:number,id:number,n:number) {
  for(const [from,to,lo,hi,color] of panels[id+'/'+n]??[]) {
    const a=from*f.length,c=to*f.length;
    // Aluminium perimeter and a recessed face, tied into the actual spandrel.
    m.box(f,frame,0xb4b9b9,a,c,y+lo,y+hi,.075,.196);
    m.box(f,plaster,color,a+.045,c-.045,y+lo+.05,y+hi-.05,.191,.217);
    m.box(f,frame,dark,a-.022,c+.022,y+hi-.002,y+hi+.036,.069,.244);
  }
}

// Segment boundaries follow the host's shop glass shader. A measured bay of
// windows does not establish a tenant, an entrance type or the text of a sign.
function ground(b:Site,m:SurveyMesh,H:Ground,f:Face,id:number) {
  const y=b.base,n=Math.max(1,Math.min(12,Math.round(f.length/5.2))),w=f.length/n;
  const fascia=id===132745?0x2e5056:id===5504?0x737674:id===5597?0xb8b7af:0x9ea6a8;
  for(let j=0;j<n;j++) {
    const a=w*j,c=a+w,mid=a+w*.5;
    const p=xyz(f,mid,0,.06);
    const floor=Math.max(y-.032,H(p[0],p[2])+.13);
    for(const x of [a+.03*w,mid,c-.03*w]) {
      const q=xyz(f,x,0,.07);
      const lo=Math.min(floor,H(q[0],q[2])+.15);
      m.box(f,frame,dark,x-.042,x+.042,lo-.095,y+2.90,-.03,.085);
      m.box(f,frame,alloy,x-.019,x+.019,lo+.012,y+2.895,.077,.099);
    }
    for(const v of [2.29,2.87])m.box(f,frame,dark,a+.038*w,c-.038*w,y+v,y+v+.049,-.013,.082);
    // Articulate the two leaves already in the host shop shader, retaining
    // the interior and reflection path through the main transparent area.
    if(w>3.18)for(const dir of [-1,1]){
      const x=mid+dir*Math.min(1.1,w*.41);
      m.box(f,frame,alloy,x-.035,x+.035,floor-.026,y+2.29,-.016,.094);
      const pull=mid+dir*.148;
      for(const v of [.963,1.33])m.box(f,frame,alloy,pull-.019,pull+.019,floor+v,floor+v+.037,.002,.138);
      m.box(f,frame,pale,pull-.016,pull+.016,floor+.925,floor+1.411,.122,.156);
      const from=dir>0?x+.035:a+.047*w,to=dir>0?c-.047*w:x-.035;
      m.box(f,frame,alloy,from,to,y+.425,y+.487,-.026,.113);
      m.box(f,pane,0x557278,from+.012,to-.012,y+.496,y+2.264,.005,.021);
    }
    m.box(f,plaster,fascia,a+.016,c-.016,y+2.954,y+3.916,-.021,.123);
    m.box(f,frame,alloy,a+.029,c-.029,y+3.916,y+3.974,-.025,.178);
    m.box(f,frame,dark,a+.033,c-.033,y+2.907,y+2.958,-.019,.206);
  }
  if(id===132745) {
    // Two-storey dark green frontage and light recessed reveals. No guessed
    // Korean text, illuminated logo or extra shop in this narrow return.
    const w=f.length, top=b.top;
    m.box(f,plaster,0x30545a,.019,w-.019,y+3.982,top-.035,-.017,.102);
    for(const part of [.06,.29,.91]) {
      const x=w*part;
      m.box(f,plaster,0xe1dfd0,x-.184,x+.184,y+3.742,top-.066,.084,.183);
    }
    m.box(f,pane,0x38535a,w*.32,w*.875,y+4.052,top-.31,.098,.112);
    m.box(f,frame,pale,w*.29-.175,w*.91+.174,top-.337,top-.088,.122,.189);
    m.box(f,frame,0xd4ad46,w-.235,w-.137,y+.195,top+.065,-.01,.152);
    m.box(f,frame,dark,.018,w-.038,top-.026,top+.119,-.018,.172);
  }
}

export function commercial(b:Site,m:SurveyMesh,H:Ground,id:number,faces:number[],review:boolean) {
  roof(b,m,id);
  for(const n of faces) {
    const f=b.foot.faces[n];
    if(!f?.clear||review)continue;
    if(id!==132745)upper(b,m,f,id);
    ground(b,m,H,f,id);
    facing(m,f,b.base,id,n);
    // Skip the random ACs, shutters and secondary shop geometry on precisely
    // these faces only. The host has already extruded its continuous shell.
    f.clear=false;
    if(b.foot.front?.face===n)b.foot.front=null;
    if(b.foot.corner?.face===n)b.foot.corner=null;
  }
}
