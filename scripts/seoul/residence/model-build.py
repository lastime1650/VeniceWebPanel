"""Build metre-local retail and gatehouse models in Blender. No image inputs.
X right, Z south, Y up in Three.js, mapped to Blender's Z-up convention."""
import bpy,json
from pathlib import Path
base=Path('refs/residence/models').resolve()
for name in ('ricenz','jangseung'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    scene.unit_settings.scale_length=1.
    plan=json.loads((base/(name+'.json')).read_text('utf8'))
    for l in plan['layers']:
        mesh=bpy.data.meshes.new(l['name'])
        v=l['vertices'];idx=l['idx']
        mesh.from_pydata([(p[0],-p[2],p[1]) for p in v],[],[idx[i:i+3] for i in range(0,len(idx),3)])
        assert not mesh.validate(verbose=True)
        mesh.update()
        assert all(face.area>1e-7 for face in mesh.polygons)
        uv=mesh.uv_layers.new(name='UVMap')
        for i,loop in enumerate(mesh.loops):
            p=v[loop.vertex_index]
            uv.data[i].uv=(p[3],1.-p[4])
        col=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        for i,p in enumerate(v):col.data[i].color=(*p[5:8],1.)
        mesh.color_attributes.active_color=col
        obj=bpy.data.objects.new(l['name'],mesh)
        scene.collection.objects.link(obj)
        obj['finish']=l['name'].rsplit('-',1)[1]
        obj['inferred']=json.dumps(plan['notes']['inferred'])
        obj['source']=plan['notes']['outline']
    bpy.ops.wm.save_as_mainfile(filepath=str(base/(name+'.blend')),compress=True)
    res=bpy.ops.export_scene.gltf(filepath=str(base/(name+'.glb')),export_format='GLB',export_yup=True,
        export_texcoords=True,export_normals=True,export_extras=True,export_materials='NONE',
        export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True)
    assert 'FINISHED' in res
