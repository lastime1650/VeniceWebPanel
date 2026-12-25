// Street-aligned soil ribbons measured back from the pedestrian edge.
// Each row is station, near edge, far edge. The profiles (metres) refer
// to the same local frames as the adjacent entrances and crossings.
import { gatePoint, foreonPt, metroPt, atGate, foreonSD, metroSD, type PointXZ } from './estateCourtPlan';
import { park28, magok } from './estateCornersPlan';
import { retaining } from './miseongPlan';
import { cabin, bridge, ricenzWalk } from './ricenzPlan';
import { east, south } from './estateFrontagePlan';
type Section=readonly [number,number,number];
type Root=readonly [number,number,string,number,number,boolean?];
type Frame=(u:number,v:number)=>PointXZ;
export type Soil={
  id:string,point:Frame,inverse:Frame,sections:Section[],roots:Root[],bb:number[],
  fill:'border'|'lawn'|'shrub'|'pocket', h:number, rounded:number
};
export const courtSoils:Soil[]=[];
function add(id:string,point:Frame,inverse:Frame,sections:Section[],roots:Root[],fill:Soil['fill'],h=.3,rounded=.42){
  const pts=sections.flatMap(([u,v,t])=>[point(u,v),point(u,t)]);
  const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);
  const bb=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
  courtSoils.push({id,point,inverse,sections,roots,bb,fill,h,rounded});
}
// One Perla (16, 100 to 104). Leave the gate's separate pedestrian paths,
// the flared drive and the service entrance on the far bank unobstructed.
add('perla-104',gatePoint,atGate,[[-35.3,4.5,8.22],[-23,3,7.20],[-15.5,1.7,6.6],[-6.23,.47,5.9],[-2.52,1.34,5.18],[-.71,2.54,3.92]],
  [[-31.7,6.42,'zelkova',5.2,3.24],[-23.8,4.93,'pine',8.52,4.45],[-16.8,4.72,'cherry',4.82,3.77],[-8.87,2.52,'pine',10.63,5.68]],
  'shrub');
add('perla-105',gatePoint,atGate,[[28.61,-.3,3.96],[32.5,-.72,3.82],[41.12,-1.27,3.39],[51.84,-2.02,2.97],[57.87,-1.85,2.73]],
  [[30,1.43,'cherry',3.73,2.46],[35.2,1.69,'zelkova',5.17,3.38],[41.77,.51,'pine',7.87,4.66],[51.3,.02,'zelkova',5.3,3.58],[55,.41,'cherry',4.3,2.67]],'border');
add('perla-201',gatePoint,atGate,[[-37.2,25.68,28],[-23.3,24.39,28.7],[-8.32,23.33,27.77],[6,22.62,26.47],[12.4,22.38,26.14]],
  [[-33.66,26.7,'pine',7.8,3.97],[-27.42,26.49,'cherry',3.81,3.42],[-21.46,26.44,'pine',9.33,4.76],[-12.59,25.05,'zelkova',4.84,3.01],[-5.03,25.69,'pine',8.88,4.79],[1.46,24.51,'cherry',4.76,3.24],[9.4,24.38,'zelkova',5.08,3.7]],'border');
add('perla-204',gatePoint,atGate,[[19.83,21.64,25.1],[22.32,21.55,27.66],[33.44,20.95,28.17],[39.22,20.67,26.93],[47.33,20.36,25.87],[58.9,19.91,23.21]],
  [[22.41,25.68,'pine',10.27,5.21],[26.72,24.01,'cherry',3.4,2.63],[31.06,25.57,'zelkova',4.52,3.41],[36.66,25.87,'cherry',4.88,3.65],[40.92,23.1,'pine',9.4,5.12],[47.55,22.77,'zelkova',4.74,3.47],[53.73,21.61,'pine',8.81,4.78]],
  'lawn');
// Gate 8. The ramp, stair and lift of the pedestrian bridge are west of
// this strip. The eastern verge is owned by estateGardenBeds.
add('gate8-208',foreonPt,foreonSD,[[-4.69,-23.67,-19.71],[-3.05,-23.54,-16.12],[9,-22.32,-15.29],[15.81,-24.03,-15.3],[23.81,-24.8,-15.37],[34.52,-23.04,-15.29],[51.77,-22.3,-15.23]],
  [[-3.88,-20.31,'zelkova',7.56,3.68],[-1.5,-17.71,'cherry',3.5,2.38],[3.07,-20.42,'cherry',4.51,2.88],[9.83,-19.48,'pine',9.48,5.52],[15.21,-20.74,'pine',8.46,4.57],[18.11,-17.83,'cherry',3.5,2.63],[23.82,-21.31,'pine',8.7,5.26],[28.2,-18.18,'cherry',4.8,3.53],[33.48,-20.75,'pine',9.57,5.47],[39.52,-19.67,'pine',8.62,4.6],[46.07,-17.79,'zelkova',6.4,3.87],[48.41,-20.38,'pine',8.3,4.65]],'lawn',.32,.91);
add('gate8-zebra',foreonPt,foreonSD,[[-6.33,-14.41,-13.42],[-5.46,-14.51,-13.04],[.54,-14.56,-13.03],[2.03,-14.36,-13.42]],
  [[-4.78,-13.78,'zelkova',9.08,4.15,false]],'shrub',.306);
add('gate8-pines',foreonPt,foreonSD,[[17.17,-31,-25.7],[43.2,-31.47,-24.37],[56.66,-32,-24.06]],
  [[21.42,-27.94,'pine',9.87,5.16],[30.54,-28.67,'pine',11.3,6.75],[38.42,-28.13,'cherry',5.13,3.51],[46.54,-27.21,'pine',8.76,5.4],[52.36,-28.99,'pine',9.24,5.29]],'lawn',.21);
// Two isolated tree pits outboard of the striped fire-rescue bays in 113/114.
add('metro-101',metroPt,metroSD,[[-9.42,5.91,7.32],[-5.48,5.91,7.32]],
  [[-7.61,6.64,'zelkova',4.94,3.02]],'pocket',.304,.21);
add('metro-102',metroPt,metroSD,[[15.45,5.91,7.32],[19.28,5.91,7.32]],
  [[17.05,6.57,'zelkova',4.41,2.78]],'pocket',.304,.21);
// The Banpo-daero row and the square are separated from the buildings
// by a pedestrian pavement. Leave full-width gaps for the two cabinets,
// the entrance, one bus bay, and the B1 sign clusters.
add('bailey-113',east.point,east.local,[[-49.08,-9.32,-7.27],[-37.76,-9.62,-7.17],[-23.01,-9.31,-7.22]],
  [[-44.58,-8.21,'plane',4.39,2.74],[-35.9,-8.24,'plane',4.78,2.76],[-27.11,-8.15,'plane',4.44,3.01]],'shrub',.32,.28);
add('bailey-114',east.point,east.local,[[-21.61,-9.42,-7.19],[-10.17,-9.31,-7.23]],
  [[-16.17,-8.36,'plane',4.76,2.66]],'border',.32,.27);
add('bailey-115',east.point,east.local,[[-5.91,-9.25,-7.21],[11.38,-9.53,-7.19],[30.67,-9.19,-7.25],[51.83,-9.47,-7.23],[67.94,-9.22,-7.28]],
  [[-2.24,-8.34,'plane',5.18,3.37],[6.02,-8.26,'plane',5.42,3.41],[14.18,-8.35,'plane',5.09,2.9],[22.46,-8.22,'plane',4.75,2.81],
   [30.63,-8.06,'plane',4.37,2.73],[38.94,-8.36,'plane',4.93,3.33],[47.25,-8.19,'plane',5.31,3.21],[55.08,-8.29,'plane',4.67,2.97],[63.61,-8.26,'plane',4.95,3.3]],'shrub',.32,.28);
// Narrow roadside planters at the shopfront. The large glazed opening is a
// pedestrian passage through the block, no additional driveway through it.
add('square-west',south.point,south.local,[[-54.3,-7.65,-5.55],[-41,-7.71,-5.62],[-36.87,-7.69,-5.57]],
  [[-49.27,-6.75,'zelkova',4.15,2.77,false],[-41.99,-6.62,'zelkova',4.53,2.81,false]],'border',.316,.29);
add('square-middle',south.point,south.local,[[-32.37,-7.72,-5.61],[-26.28,-7.66,-5.58]],
  [[-29.91,-6.69,'zelkova',5.05,3.23,false]],'pocket',.31,.25);
add('square-front',south.point,south.local,[[-23.47,-7.65,-5.56],[-12.6,-7.64,-5.49],[7.11,-7.57,-5.51]],
  [[-20.15,-6.53,'zelkova',4.82,2.68,false],[-12.33,-6.62,'zelkova',4.47,2.81,false],
   [-4.27,-6.68,'zelkova',5.09,3.29,false],[3.41,-6.62,'zelkova',4.74,3.06,false]],'border',.313,.24);
// Stations 23,127,128. Keep the existing digital-map paving clear at the
// three-way junction. The camera at 129 is under the garden and is excluded.
add('ricenz-241',cabin.point,cabin.local,[[4.26,.34,4.7],[5.41,-1.19,7.46],[8.91,-1.57,8.83],[12.47,-1.42,8.32],[14.42,-.31,5.77]],
  [[5.97,5.81,'cherry',3.65,2.67],[8.4,4.52,'cherry',3.01,2.73],[11.08,4.65,'cherry',3.73,2.65],
  [9.18,1.31,'cherry',3.19,2.44],[12.9,1.31,'cherry',3.41,2.49]],'lawn',.294,.34);
add('ricenz-corner',cabin.point,cabin.local,[[.6,5.29,6.88],[2.24,5.15,8.11],[3.95,5.28,7.84]],
  [[1.91,6.48,'zelkova',5.12,3.59,false]],'shrub',.29,.32);
add('ricenz-250',bridge.point,bridge.local,[[.52,3.26,6.35],[3.91,3.28,8.32],[7.75,3.27,8.65],[15.31,3.37,9.82],[19.88,3.38,7.71]],
  [[2.3,5.69,'zelkova',4.49,4.05,false],[6.29,6.4,'pine',7.93,4.9,false],
  [10.65,6.27,'zelkova',5.22,3.67,false],[15.08,7.43,'pine',7.88,5.65,false],[18.17,6.1,'cherry',3.69,2.81]],'shrub',.189);
add('asterium-pines',park28.point,park28.local,[[-16.11,-11.2,4.37],[-13.1,-14.87,9.91],[-9.37,-13.92,15.19],[-8.34,-7.86,16.73]],
  [[-14.3,-7.69,'pine',9.04,4.15,true],[-12.44,3.71,'pine',10.1,4.583,true],[-9.77,11.28,'pine',9.21,4.14,true],
  [-11.36,-11.27,'pine',9.47,4.17,true],[-9.52,1.94,'cherry',4.18,3.03]],'lawn',.17);
add('asterium-east',park28.point,park28.local,[[11.09,-17.7,-9.52],[14.23,-18.77,-7.71],[16.14,-17.16,-7.71]],
  [[12.57,-11.65,'pine',6.82,4.76,true],[15.12,-13.81,'cherry',3.47,2.61]],'border',.21);
add('magok17-edge',magok.point,magok.local,[[-21.38,-14.31,-11.22],[-16.18,-15.14,-10.69],[-10.27,-15.68,-10.49]],
  [[-19.02,-12.47,'zelkova',6.85,4.26],[-12.67,-13.86,'pine',6.33,4.38,true]],'border',.21);
const hill=retaining[1].axis;
add('miseong-rise',hill.point,hill.local,[[1.7,.48,1.46],[4.7,.47,3.75],[9,.52,5.48],[12.02,.62,3.48]],
  [[4.1,1.73,'pine',6.46,3.91,false],[7.63,2.46,'zelkova',6.71,4.73],[10.82,1.74,'pine',7.92,4.58,false]],'shrub',.2);
add('ricenz-slope',ricenzWalk.point,ricenzWalk.local,
  [[-12.52,11.47,16.97],[-9.26,8.23,14.36],[-4.16,5.61,11.31],[-.37,4.15,10.13],[3.3,3.66,9.93]],
  [[-10.24,13.44,'pine',6.54,3.94,false],[-8.38,11.49,'cherry',4.8,3.09],
   [-6.54,9.06,'pine',5.74,3.54,false],[-2.44,9.43,'pine',8.19,4.77,false],
   [1.02,6.32,'cherry',3.86,2.76]],'border',.24);
add('ricenz-pines',ricenzWalk.point,ricenzWalk.local,[[3.64,2.91,6.02],[9.54,2.54,9.63],[16.72,2.61,9.36],[25.33,2.85,10.14],[33.1,3.41,8.03]],
  [[5.66,5.14,'pine',8.49,5.52,false],[9.46,4.08,'cherry',4.03,3.27],[10.94,7.42,'pine',8.32,4.51,false],
   [15.31,6.23,'zelkova',5.59,4.36],[19.13,6.82,'pine',10.06,5.38,false],[22.11,4.27,'cherry',4.32,3.18],
   [24.81,7.87,'pine',7.48,5.39,false],[29.78,6.61,'pine',8.97,5.47,false]],'border',.21);
export function courtSoilAt(t:Soil,u:number):PointXZ{
  const sec=t.sections;
  let i=1;
  while(i+1<sec.length&&u>sec[i][0])i++;
  const [a,v,w]=sec[i-1],[b,j,k]=sec[i];
  const d=Math.max(0,Math.min(1,(u-a)/(b-a)));
  const r=Math.min(t.rounded,(w-v)*.42,(k-j)*.42);
  const dist=Math.max(0,r-Math.min(u-sec[0][0],sec[sec.length-1][0]-u));
  const curve=r-Math.sqrt(Math.max(0,r*r-dist*dist));
  return [v+(j-v)*d+curve,w+(k-w)*d-curve];
}
export const soilNear=(t:Soil,x:number,z:number,size=200)=>
  t.bb[0]<=x+size&&t.bb[1]<=z+size&&t.bb[2]>=x&&t.bb[3]>=z;
const cells=new Map<number,Soil[]>();
for(const soil of courtSoils){
  for(let i=Math.floor((soil.bb[0]-4)/200);i<=Math.floor((soil.bb[2]+4)/200);i++)
    for(let j=Math.floor((soil.bb[1]-4)/200);j<=Math.floor((soil.bb[3]+4)/200);j++){
      const id=i*1024+j;
      const list=cells.get(id)??[];list.push(soil);cells.set(id,list);
    }
}
export const courtSoilIn=(x:number,z:number)=>cells.get(Math.floor(x/200)*1024+Math.floor(z/200));
export function courtRootConflict(x:number,z:number,r:number){
  const soils=courtSoilIn(x,z);
  if(!soils)return false;
  const margin=Math.max(.14,Math.min(2.71,r));
  for(const t of soils){
    const [u,v]=t.inverse(x,z),start=t.sections[0][0],end=t.sections[t.sections.length-1][0];
    if(u<start-margin||u>end+margin)continue;
    const [a,b]=courtSoilAt(t,Math.max(start,Math.min(end,u)));
    if(v>a-margin&&v<b+margin)return true;
  }
  return false;
}
