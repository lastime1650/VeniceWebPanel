(async () => {
  const pr = window.__lab.photoreal; pr.lampDirect = true;
  await new Promise((r) => setTimeout(r, 3000));
  let ims = 0, emis = []; window.__lab.scene.traverse((o) => { if (o.isInstancedMesh) { ims++; const m = o.material; if (m?.emissive && (m.emissiveIntensity ?? 0) > 0) emis.push(`${o.name || o.parent?.name}:${m.emissive.getHexString()}x${m.emissiveIntensity}:${o.count}`); } });
  return { lampN: window.__prPR.prLampN.value, found: pr.lampPos?.length, instMeshes: ims, emissiveIMs: emis.slice(0, 12), enabled: pr.enabled, sample: window.__prPR.prLampP.value.slice(0, 2).map((v) => v.toArray().map((x) => +x.toFixed(5))) };
})()
