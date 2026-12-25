// Derived ground vertices. Keep a separate 200 m copy so eviction of the
// source km while moving cannot change materials on a retained chunk.
const N=401, D=81;
type Index={tiles:Record<string,string>};
export class CityBlocks {
  private ready=fetch('/seoul-cover/index.json').then(r=>{
    if (!r.ok) throw Error('Missing surface mesh index');
    return r.json() as Promise<Index>;
  }).catch(()=>{this.failures++;return null;});
  private tiles=new Map<string,Promise<Uint8Array|null>>();
  private loading=0;
  private failures=0;
  private built=0;
  private dead=false;
  get busy(){return this.loading>0;}
  private async tile(key:string,x:number,z:number) {
    this.loading++;
    try {
      const tag=(await this.ready)?.tiles[key];
      if(!tag||this.dead)return null;
      const r=await fetch('/seoul-cover/'+key+'.bin?v='+tag);
      if(!r.ok||!r.body)throw Error(key);
      const data=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const v=new DataView(data);
      if(v.getUint32(0)!==0x53564731||v.getInt32(4,true)!==x||v.getInt32(8,true)!==z||
        v.getUint16(12,true)!==N||v.getUint16(14,true)!==4||data.byteLength!==16+N*N*4)throw Error(key);
      return new Uint8Array(data,16);
    } catch {this.failures++;return null;}
    finally {this.loading--;}
  }
  async vertices(x:number,z:number) {
    const a=Math.floor(x/1000),b=Math.floor(z/1000),key=a+'_'+b;
    const job=this.tiles.get(key)??this.tile(key,a*1000,b*1000);
    this.tiles.delete(key);this.tiles.set(key,job);
    if(this.tiles.size>9)this.tiles.delete(this.tiles.keys().next().value!);
    const packed=await job;
    if(!packed||this.dead)return;
    const out=new Uint8Array(D*D*4),u=(x-1000*a)*.4,v=(z-1000*b)*.4;
    for(let j=0;j<D;j++){
      const start=((v+j)*N+u)*4;
      out.set(packed.subarray(start,start+D*4),j*D*4);
    }
    this.built++;
    return out;
  }
  status(){return {built:this.built,tiles:this.tiles.size,failures:this.failures};}
  dispose(){this.dead=true;this.tiles.clear();}
}
