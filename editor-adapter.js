var VaelwynRegion = pc.createScript('vaelwynRegion');
VaelwynRegion.attributes.add('seed',{type:'number',default:14281,precision:0});
VaelwynRegion.attributes.add('size',{type:'number',default:256,precision:0});
VaelwynRegion.attributes.add('configuration',{type:'asset',assetType:'json',description:'Optional world-config.json; overrides placements by stable ID.'});
VaelwynRegion.attributes.add('cobblestone',{type:'asset',assetType:'texture'});
VaelwynRegion.attributes.add('templateRoot',{type:'entity',description:'Disabled parent containing named model templates. Children should have exact asset names.'});
VaelwynRegion.prototype.initialize=function(){
 if(!globalThis.VaelwynWorld||!globalThis.VaelwynRenderer)throw Error('Load world.js and renderer.js before the adapter.');
 const cfg=this.configuration?.resource||{},templates={};
 if(this.templateRoot)for(const e of this.templateRoot.children)templates[e.name]=e;
 const w=VaelwynWorld.generate({...cfg,seed:this.seed,size:this.size});
 this.region=VaelwynRenderer.build(pc,this.app,this.entity,w,templates,this.cobblestone?.resource);
 if(this.region.missing.length)console.warn('Vaelwyn missing templates:',this.region.missing);
 this.on('destroy',()=>this.region?.group.destroy());
};
