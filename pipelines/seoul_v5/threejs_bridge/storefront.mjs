// Daylight QA adapter. The host keeps its camera, environment, tone operator and shadows.
import * as THREE from 'three'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
export * from './index.mjs'

export async function urbanReflections(url){
  const texture=await new HDRLoader().loadAsync(url)
  texture.mapping=THREE.EquirectangularReflectionMapping
  texture.name='Seoul QA | Urban street'
  return texture
}

// One nearest sample per existing atlas cell, only for the non-print UV strip.
// The extra black row prevents the lower signage atlas from reading the last cell.
export function fixtureMaps({charts,step,cols}){
  if(step<4||cols!==Math.floor(2048/step))throw Error('invalid UV grid')
  const rows=Math.ceil(512/step)+1
  const illumination=new Uint16Array(cols*rows*4), bulbs=new Uint8Array(cols*rows*4)
  for(const [key,v] of Object.entries(charts)){
    const offset=4*Number(key)
    if(offset>=illumination.length-4*cols)throw Error('outside UV strip')
    for(let i=0;i<3;i++){
      if(!Number.isFinite(v[i])||v[i]<0)throw Error('invalid fixture')
      illumination[offset+i]=THREE.DataUtils.toHalfFloat(v[i])
      if(v[3])bulbs[offset+i]=[238,211,173][i]
    }
    illumination[offset+3]=THREE.DataUtils.toHalfFloat(1)
    bulbs[offset+3]=255
  }
  const map=(array,kind,type,space)=>{
    const t=new THREE.DataTexture(array,cols,rows,THREE.RGBAFormat,type)
    t.name=kind
    t.colorSpace=space
    t.channel=0
    t.repeat.set(2048/(step*cols),2048/(step*rows))
    t.minFilter=t.magFilter=THREE.NearestFilter
    t.needsUpdate=true
    return t
  }
  return {lighting:map(illumination,'Fixture irradiance',THREE.HalfFloatType,THREE.NoColorSpace),
    bulbs:map(bulbs,'Shop luminaires',THREE.UnsignedByteType,THREE.SRGBColorSpace)}
}

// The old Blender stone trials used a warm diffuse swatch under Nishita daylight.
// Use a neutral grey granite reflectance for the map. Limit the change to the named
// cladding cells. The original weathering, signs and all surrounding surfaces are preserved.
const granite={greycut:[206,210,215],spandrel:[218,223,230]}
function reflectance(mesh,{charts,step,cols,neutral}){
  const rgb=mesh.geometry.getAttribute('color')
  const uv=mesh.geometry.getAttribute('uv')
  const factor={}
  for(const [finish,newRGB] of Object.entries(granite)){
    const pigment=c=>new THREE.Color().setRGB(c[0]/255,c[1]/255,c[2]/255,THREE.SRGBColorSpace)
    const a=pigment(newRGB),b=pigment(neutral[finish])
    factor[finish]=[a.r/b.r,a.g/b.g,a.b/b.b]
  }
  let treated=0
  for(let i=0;i<uv.count;i++){
    if(uv.getY(i)>=.25)continue
    const key=Math.floor(uv.getX(i)*2048/step)+cols*Math.floor(uv.getY(i)*2048/step)
    const f=factor[charts[key]?.[4]]
    if(!f)continue
    rgb.setXYZ(i,rgb.getX(i)*f[0],rgb.getY(i)*f[1],rgb.getZ(i)*f[2])
    ++treated
  }
  if(treated)rgb.needsUpdate=true
  return treated
}

export function fitStorefront(block,night,profile,urban){
  const {lighting,bulbs}=fixtureMaps(profile)
  let graniteVertices=0,fixtures=0
  for(const layer of Object.values(profile.charts))fixtures+=layer[3]
  for(const mesh of block.group.children){
    if(!mesh.isBatchedMesh)continue
    const m=mesh.material
    if(m.name==='MAT_SEOUL_GLASS'){
      // Reflection capture from the same licensed street HDRI as the Blender QA.
      m.envMap=urban
      m.roughness=.045
      m.metalness=.22
      m.opacity=.60
    }else{
      m.lightMap=lighting
      if(m.name==='MAT_SEOUL_SHARED_PROPS'){
        m.roughness=.445
        m.metalness=.24
        if(fixtures){
          // Existing ceiling lights are on during shop hours, independent of night signs.
          night.materials.delete(m)
          m.emissive.setRGB(1,1,1)
          m.emissiveMap=bulbs
          m.emissiveIntensity=.55
        }
      }else graniteVertices+=reflectance(mesh,profile)
    }
    m.needsUpdate=true
  }
  if(!fixtures)bulbs.dispose()
  return {fixtures,graniteVertices,charts:Object.keys(profile.charts).length,
    textureBytes:lighting.image.data.byteLength+(fixtures?bulbs.image.data.byteLength:0)}
}
