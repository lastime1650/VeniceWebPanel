// Intentionally renderer-free. The host owns scene, renderer, environment, output and program warmup.
import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

export function loaderFor(renderer) {
  const ktx=new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
  const loader=new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
  return {loader,dispose:()=>ktx.dispose()}
}
export function nightController(){
  const uNightFactor={value:0},materials=new Set()
  return {uNightFactor,materials,set(value){
    if(!Number.isFinite(value))throw Error('night factor')
    uNightFactor.value=THREE.MathUtils.clamp(value,0,1)
    for(const m of materials)m.emissiveIntensity=uNightFactor.value
  }}
}
// Tangent-space derivative of continuous periodic glass displacement, expressed in metre UVs.
function paneNormal(){
  const n=96, pixels=new Uint8Array(n*n*4)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const a=x*2*Math.PI/n,b=y*2*Math.PI/n,i=(y*n+x)*4
    pixels[i]=Math.round(127.5+106*Math.sin(a)+18*Math.sin(2*a+b))
    pixels[i+1]=Math.round(127.5+105*Math.cos(b)+9*Math.sin(2*a+b))
    pixels[i+2]=pixels[i+3]=255
  }
  const t=new THREE.DataTexture(pixels,n,n)
  t.name='Seoul glass slope'
  t.channel=1
  t.wrapS=t.wrapT=THREE.RepeatWrapping
  t.magFilter=THREE.LinearFilter
  t.minFilter=THREE.LinearMipMapLinearFilter
  t.generateMipmaps=true
  t.repeat.set(1/2.75,1/2.75)
  t.needsUpdate=true
  return t
}
// The legacy WebGL path uses stock MeshStandardMaterial. Leave the source attributes
// untouched for the node registry. Only the batch gets a linear RGB pigment multiplier.
function webglGeometry(g,mat){
  if(!mat.userData.seoulPigment)return g
  const c=g.getAttribute('color'), rgb=new Float32Array(c.count*3)
  for(let i=0;i<c.count;i++){
    const tone=.93+.14*c.getY(i), damp=c.getX(i)
    rgb[3*i]=tone*(1-.16*damp)
    rgb[3*i+1]=tone*(1-.18*damp)
    rgb[3*i+2]=tone*(1-.215*damp)
  }
  const temp=new THREE.BufferGeometry()
  temp.setIndex(g.index)
  for(const [k,v] of Object.entries(g.attributes))if(k!=='color')temp.setAttribute(k,v)
  temp.setAttribute('color',new THREE.BufferAttribute(rgb,3))
  return temp
}
export function configureMaterial(m,night,registry,albedo){
  const glass=m.name==='MAT_SEOUL_GLASS'
  for(const t of [m.map,m.emissiveMap]) if(t)t.colorSpace=THREE.SRGBColorSpace
  for(const t of [m.roughnessMap,m.normalMap]) if(t){
    t.colorSpace=THREE.NoColorSpace
    t.channel=1
    t.wrapS=t.wrapT=THREE.RepeatWrapping
  }
  m.userData.materialId=glass?1:0
  m.userData.gi=glass?'none':'static'
  m.userData.voxelAlbedo=albedo
  m.userData.seoulPigment=!registry&&!glass
  m.vertexColors=m.userData.seoulPigment
  m.emissiveIntensity=night.uNightFactor.value
  if(glass){
    m.roughness=.082
    if(!registry){
      if(!m.normalMap)m.normalMap=paneNormal()
      if(m.normalMap.name==='Seoul glass slope')m.normalScale.set(.022,.022)
    }
    m.transparent=true
    m.depthWrite=false
    m.opacity=.54
  }
  night.materials.add(m)
  registry?.tagPort(m,'seoul-v5',{night:night.uNightFactor,albedo,glass})
  return m
}
export function levelsOf(root){
  const levels=[]
  for(let i=0;i<3;i++){
    const group=root.getObjectByName('LOD'+i)
    if(!group)throw Error('missing LOD'+i)
    const parts=[]
    group.traverse(o=>{
      if(!o.isMesh)return
      for(const [key,size] of Object.entries({position:3,normal:3,uv:2,uv1:2,color:4})){
        const attr=o.geometry.getAttribute(key)
        if(!attr||attr.itemSize!==size||attr.count!==o.geometry.attributes.position.count)throw Error('bad attribute '+key)
      }
      parts.push(o)
    })
    if(!parts.length)throw Error('empty LOD')
    levels.push(parts)
  }
  return levels
}
// Batch only identical material resources. Unique atlases cannot be aliased by material name.
export function assemble(entries,props=new Map()){
  const group=new THREE.Group(),pools=new Map(),sockets=new Map()
  const levels=entries.map(()=>[[],[],[]])
  entries.forEach(({root,x,z,ground},index)=>{
    if(![x,z,ground].every(Number.isFinite))throw Error('terrain datum')
    const placement=new THREE.Matrix4().makeTranslation(x,ground+.26,z)
    root.updateMatrixWorld(true)
    levelsOf(root).forEach((meshes,lod)=>meshes.forEach(obj=>{
      const mat=obj.material
      if(!pools.has(mat))pools.set(mat,[])
      pools.get(mat).push({geo:obj.geometry,matrix:placement.clone().multiply(obj.matrixWorld),index,lod})
    }))
    root.traverse(n=>{
      if(!n.name.startsWith('SOCKET_'))return
      const key=n.name.split('_')[1]
      if(!props.has(key))return
      if(!sockets.has(key))sockets.set(key,[])
      sockets.get(key).push(placement.clone().multiply(n.matrixWorld))
    })
  })
  for(const [mat,instances] of pools){
    const unique=[...new Set(instances.map(v=>v.geo))]
    const nv=unique.reduce((s,g)=>s+g.attributes.position.count,0)
    const ni=unique.reduce((s,g)=>s+(g.index?.count??0),0)
    const mesh=new THREE.BatchedMesh(instances.length,nv,ni,mat)
    const ids=new Map(unique.map(g=>{
      const batchGeo=webglGeometry(g,mat)
      const id=mesh.addGeometry(batchGeo)
      if(batchGeo!==g)batchGeo.dispose()
      return [g,id]
    }))
    for(const it of instances){
      const id=mesh.addInstance(ids.get(it.geo))
      mesh.setMatrixAt(id,it.matrix)
      mesh.setVisibleAt(id,it.lod===0)
      levels[it.index][it.lod].push([mesh,id])
    }
    mesh.castShadow=!mat.transparent
    mesh.receiveShadow=true
    group.add(mesh)
  }
  for(const [key,transforms] of sockets){
    const {geometry,material}=props.get(key)
    const mesh=new THREE.InstancedMesh(geometry,material,transforms.length)
    transforms.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
    mesh.instanceMatrix.needsUpdate=true
    group.add(mesh)
  }
  const current=new Uint8Array(entries.length)
  return {group,select(index,lod){
    if(!levels[index]?.[lod])throw Error('invalid LOD')
    if(current[index]===lod)return
    for(const [mesh,id] of levels[index][current[index]])mesh.setVisibleAt(id,false)
    for(const [mesh,id] of levels[index][lod])mesh.setVisibleAt(id,true)
    current[index]=lod
  },dispose(){
    group.removeFromParent()
    for(const child of group.children){child.dispose();if(child.isBatchedMesh)child.geometry.dispose()}
    group.clear()
  }}
}
export function releaseSource(root,night){
  const resources=new Set()
  root.traverse(o=>{
    if(!o.isMesh)return
    resources.add(o.geometry)
    resources.add(o.material)
    night.materials.delete(o.material)
    for(const v of Object.values(o.material))if(v?.isTexture)resources.add(v)
  })
  for(const resource of resources)resource.dispose()
}
