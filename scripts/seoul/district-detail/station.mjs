export function station(pose,fov){
 const [x,y,z,u,h,v]=pose, dx=u-x,dz=v-z;
 const lat=37.5025-z/110574,lon=127.115+x/(111320*Math.cos(37.5025*Math.PI/180));
 const pan=Math.atan2(dx,-dz)*180/Math.PI,tilt=Math.atan2(h-y,Math.hypot(dx,dz))*180/Math.PI;
 return 'http://localhost:3847/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&renderer=webgl&at='+lat.toFixed(9)+','+lon.toFixed(9)+'&view='+[pan,tilt,y,fov].map(n=>n.toFixed(6)).join(',');
}
