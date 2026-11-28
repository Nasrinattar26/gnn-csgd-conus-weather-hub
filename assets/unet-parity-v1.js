/* Independent extension; Step 29 keeps ownership of the forecast controller. */
(() => {
  'use strict';
  const IDS=['raw_hrrr','ann_operational','gnn_operational','cnn_csgd','unet_csgd'];
  const LABELS=['Raw HRRR','ANN-CSGD','GNN-CSGD','CNN-CSGD','U-Net-CSGD'];
  const COLORS=['#326fa8','#bf493e','#218b63','#8854b9','#087e86'];
  const THRESHOLDS={6:[6.35,12.7,25.4,50.8],12:[12.7,25.4,50.8,76.2],24:[12.7,25.4,50.8,76.2,127]};
  // Each metric points to its exact retained diagnostic; no scores are computed in the browser.
  const METRICS=[
    ['crps','CRPS','models','crps','Lower is better; millimetres.'],
    ['crpss','CRPSS versus raw HRRR','models','crpss','Higher is better; zero equals the raw HRRR reference.'],
    ['brier','Brier score','threshold','brier','Lower is better.'],
    ['bss_raw','Brier Skill Score versus raw HRRR','threshold','bss_raw','Higher is better; zero equals raw HRRR.'],
    ['bss_monthly','Brier Skill Score versus monthly climatology','threshold','bss_monthly','Higher is better. An unavailable reference produces no value.'],
    ['roc_auc','ROC AUC','threshold','roc_auc','Higher is better. Requires both observed events and non-events.'],
    ['roc_curve','ROC curves','threshold','roc_auc','Exact empirical ROC with tied probabilities grouped.'],
    ['reliability','Reliability diagrams','threshold','ece','Closer to the diagonal is better. Empty bins are omitted.'],
    ['ece','Expected calibration error','threshold','ece','Lower is better; ten probability bins.'],
    ['usage','Probability-bin usage','threshold','ece','Counts in ten probability bins. Table values show ECE.'],
    ['reliability_penalty','Normalized reliability penalty','threshold','reliability_penalty','Lower is better. Undefined for a constant observed event.'],
    ['resolution','Normalized resolution','threshold','resolution','Higher is better. Undefined for a constant observed event.'],
    ...[['mae','MAE'],['rmse','RMSE'],['bias','Mean bias']].map(([k,l])=>[k,l,'models',k,k==='bias'?'Closer to zero is better; millimetres.':'Lower is better; millimetres.']),
    ...[['mse','MSE'],['correlation','Correlation'],['prediction_efficiency','Prediction efficiency']].map(([k,l])=>[k,l,'continuous',k,k==='mse'?'Lower is better; squared millimetres.':'Higher is better; undefined when the reference variance is zero.']),
    ...[['csi','Critical success index'],['ets','Equitable threat score'],['hss','Heidke skill score'],['tss','True skill statistic'],['pod','Probability of detection'],['far','False alarm ratio'],['pofd','Probability of false detection'],['frequency_bias','Event frequency bias'],['pc','Percent correct']].map(([k,l])=>[k,l,'categorical',k,'Forecast probability ≥ the selected cutoff; identical observed events for all systems. Undefined denominators are shown as unavailable.']),
    ...[['rps','Ranked probability score'],['rps_normalized','Normalized ranked probability score'],['rpss_monthly','Ranked probability skill versus monthly climatology'],['multicategory_brier','Multicategory Brier score']].map(([k,l])=>[k,l,'ranked',k,'Ordered fixed precipitation thresholds; shared cells across all thresholds. Missing monthly references remain unavailable.'])
  ];
  const need=(x,m)=>{if(!x)throw new Error(m);};
  const number=x=>typeof x==='number'&&Number.isFinite(x);
  const fmt=x=>number(x)?x.toLocaleString(undefined,{maximumFractionDigits:6}):'Unavailable';
  const utc=x=>new Date(x).toISOString().slice(0,16).replace('T',' ')+' UTC';
  const initISO=x=>`${x.slice(0,4)}-${x.slice(4,6)}-${x.slice(6,8)}T${x.slice(8,10)}:00:00Z`;
  function validInit(x){return /^\d{8}(00|06|12|18)$/.test(x)&&Number.isFinite(Date.parse(initISO(x)))&&new Date(initISO(x)).toISOString().replace(/[-:TZ.]/g,'').slice(0,10)===x;}
  function validateCatalog(doc,kind){
    need(doc.schema_version===1&&doc.version==='unet_operational_parity_v1'&&doc.kind===kind&&Array.isArray(doc.runs),'Unsupported comparison catalog.');
    const seen=new Set();for(const r of doc.runs){need(validInit(r.initialization)&&!seen.has(r.initialization),'Invalid comparison initialization.');seen.add(r.initialization);
      if(kind==='five-system'){need(Array.isArray(r.windows)&&r.windows.length===20,'Incomplete forecast-window catalog.');const keys=new Set();for(const w of r.windows){const key=`${w.duration_hours}:${w.start}:${w.end}`;need([6,12,24].includes(w.duration_hours)&&w.end-w.start===w.duration_hours&&w.start>=0&&w.start%6===0&&w.end<=48&&!keys.has(key)&&['VERIFIED','WAITING'].includes(w.status),'Invalid comparison window.');keys.add(key);}}
      else need(Array.isArray(r.ero),'Invalid WPC catalog.');}
    return doc.runs.slice().sort((a,b)=>b.initialization.localeCompare(a.initialization));
  }
  function asset(base,path,prefix){need(typeof path==='string'&&path.startsWith(prefix)&&!path.split('/').some(x=>x==='.'||x==='..')&&!/[?#%\\]/.test(path),'Invalid archive path.');return new URL(path,base).href;}
  async function json(base,path){const r=await fetch(new URL(path,base).href,{cache:'no-cache'});need(r.ok,'Published catalog or scores are temporarily unavailable.');return r.json();}
  function fill(el,items,old){const fragment=document.createDocumentFragment();for(const [value,label] of items){const opt=document.createElement('option');opt.value=String(value);opt.textContent=label;fragment.append(opt);}el.replaceChildren(fragment);el.value=items.some(x=>String(x[0])===String(old))?String(old):String(items[0]?.[0]??'');el.disabled=!items.length;}
  function values(doc,row,metric,cutoff){const [,,area,key]=metric;return IDS.map(id=>{if(area==='models')return doc.models[id]?.[key];if(area==='threshold')return row?.models[id]?.[key];if(area==='continuous')return doc.extended.models[id]?.[key];if(area==='ranked')return doc.extended.ranked.models[id]?.[key];const j=doc.thresholds.indexOf(row);return doc.extended.thresholds[j]?.models[id]?.categorical_probability[String(cutoff)]?.[key];});}
  function svgNode(tag,attrs={},text){const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,String(v));if(text!==undefined)el.textContent=text;return el;}
  function chart(target,vals,curves,mode,title){
    target.replaceChildren();const svg=svgNode('svg',{viewBox:'0 0 780 360',role:'img','aria-label':title});target.append(svg);
    if(curves){const ymax=mode==='usage'?Math.max(1,...curves.flatMap(x=>x.map(p=>p[1]))):1;
      for(let i=0;i<=4;i++){const t=i/4;svg.append(svgNode('line',{x1:58,y1:300-t*255,x2:745,y2:300-t*255,stroke:'#e1e8ee'}),svgNode('text',{x:45,y:305-t*255,'text-anchor':'end','font-size':12,fill:'#607488'},fmt(t*ymax)),svgNode('text',{x:58+t*687,y:322,'text-anchor':'middle','font-size':12,fill:'#607488'},fmt(t)));}
      if(mode!=='usage')svg.append(svgNode('line',{x1:58,y1:300,x2:745,y2:45,stroke:'#93a5b2','stroke-dasharray':'5 5'}));
      curves.forEach((points,j)=>{if(!points.length)return;svg.append(svgNode('polyline',{points:points.map(([x,y])=>`${58+x*687},${300-y/ymax*255}`).join(' '),fill:'none',stroke:COLORS[j],'stroke-width':2.5}));if(mode==='reliability')for(const[x,y]of points)svg.append(svgNode('circle',{cx:58+x*687,cy:300-y*255,r:3,fill:COLORS[j]}));});
      const labels=mode==='roc_curve'?['False-positive rate','True-positive rate']:mode==='usage'?['Forecast probability','Cell count']:['Mean forecast probability','Observed frequency'];
      svg.append(svgNode('text',{x:400,y:351,'text-anchor':'middle','font-size':12},labels[0]),svgNode('text',{x:58,y:24,'font-size':12},labels[1]));
      const legend=document.createElement('div');legend.className='up-legend';LABELS.forEach((label,j)=>{const span=document.createElement('span');const swatch=document.createElement('span');swatch.className='up-swatch';swatch.style.background=COLORS[j];span.append(swatch,document.createTextNode(label));legend.append(span);});target.append(legend);return;
    }
    const finite=vals.filter(number),low=Math.min(0,...finite),high=Math.max(0,...finite);const span=high-low||1;const x=v=>185+(v-low)/span*480;const zero=x(0);
    svg.append(svgNode('line',{x1:zero,y1:18,x2:zero,y2:303,stroke:'#c5d4de'}));
    vals.forEach((value,j)=>{const y=35+j*55;svg.append(svgNode('text',{x:166,y:y+19,'text-anchor':'end','font-size':14,fill:'#183049'},LABELS[j]));if(number(value)){const end=x(value);svg.append(svgNode('rect',{x:Math.min(zero,end),y,width:Math.max(1,Math.abs(end-zero)),height:29,rx:3,fill:COLORS[j]}));}svg.append(svgNode('text',{x:683,y:y+19,'font-size':13,fill:'#183049'},fmt(value)));});
  }
  async function comparison(base){
    const $=id=>document.getElementById('up-'+id);if(!$('init'))return;let runs=[],doc=null,generation=0;const url=new URL(location.href);
    fill($('metric'),METRICS.map(x=>[x[0],x[1]]),url.searchParams.get('five_metric')||'crps');
    function run(){return runs.find(r=>r.initialization===$('init').value);}
    function windows(){return(run()?.windows||[]).filter(r=>r.duration_hours===Number($('duration').value));}
    function options(){const old=$('window').value;fill($('window'),windows().map(w=>[`${w.start}:${w.end}`,`f${String(w.start).padStart(2,'0')}–f${String(w.end).padStart(2,'0')} · ${w.status==='VERIFIED'?'Verified':'Pending'}`]),old);fill($('threshold'),THRESHOLDS[Number($('duration').value)].map(x=>[x,`${x} mm / ${Number((x/25.4).toFixed(2))} inch`]),$('threshold').value);const r=run();$('badge').textContent=r?`${r.windows.filter(w=>w.status==='VERIFIED').length}/20 windows verified`:'No dates';}
    function render(){if(!doc)return;const metric=METRICS.find(x=>x[0]===$('metric').value),mm=Number($('threshold').value),row=doc.thresholds.find(x=>x.threshold_mm===mm);const vals=values(doc,row,metric,Number($('cutoff').value));$('metric-title').textContent=metric[1];$('convention').textContent=metric[4]+(row?.climatology_note&&metric[0].includes('monthly')?' '+row.climatology_note:'');$('threshold').disabled=['models','continuous','ranked'].includes(metric[2]);$('cutoff-label').hidden=metric[2]!=='categorical';
      const n=metric[2]==='ranked'?doc.extended.ranked.n_samples:['models','continuous'].includes(metric[2])?doc.n_samples:row?.n_samples;const population=`Shared observed land cells: ${Number(n||0).toLocaleString()}`;$('population').textContent=population+(row&&!['models','continuous','ranked'].includes(metric[2])?` · Observed exceedances: ${row.n_events.toLocaleString()}`:'');
      const fragment=document.createDocumentFragment();vals.forEach((value,j)=>{const tr=document.createElement('tr');for(const text of[LABELS[j],fmt(value)]){const td=document.createElement('td');td.textContent=text;tr.append(td);}fragment.append(tr);});$('values').replaceChildren(fragment);
      let curves=null;if(metric[0]==='roc_curve')curves=IDS.map(id=>row?.models[id]?.roc.points.map(p=>p.slice(0,2))||[]);if(['reliability','usage'].includes(metric[0]))curves=IDS.map(id=>(row?.models[id]?.bins||[]).filter(b=>b.n>0).map(b=>metric[0]==='usage'?[(b.lower+b.upper)/2,b.n]:[b.mean_probability,b.event_frequency]));chart($('chart'),vals,curves,metric[0],metric[1]);$('results').hidden=false;
      const state=new URL(location.href);for(const [key,value]of Object.entries({five_init:$('init').value,five_duration:$('duration').value,five_window:$('window').value,five_metric:$('metric').value,five_threshold:$('threshold').value}))state.searchParams.set(key,value);history.replaceState(null,'',state);
    }
    async function select(){const current=++generation;doc=null;$('results').hidden=true;const r=run(),w=windows().find(x=>`${x.start}:${x.end}`===$('window').value);if(!r||!w)return;const origin=Date.parse(initISO(r.initialization));$('period').textContent=`Initialized ${utc(origin)} · Valid ${utc(origin+w.start*3600000)} to ${utc(origin+w.end*3600000)}`;if(w.status!=='VERIFIED'){$('status').textContent=w.reason||'Awaiting matched forecasts or observations.';return;}$('status').textContent='Loading matched scores…';try{const path=asset(base,w.scores,`products/unet_comparison_v1/${r.initialization}/`);const result=await json(base,path);if(current!==generation)return;need(result.initialization===r.initialization&&result.duration_hours===w.duration_hours&&result.start===w.start&&result.end===w.end&&JSON.stringify(result.model_ids)===JSON.stringify(IDS),'Score timing or model identity differs.');doc=result;$('status').textContent='Verified on shared MRMS observations.';$('download').href=path;
      const dl=document.createElement('dl');for(const [key,info]of Object.entries(doc.model_provenance)){const j=IDS.indexOf(key);const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=LABELS[j];dd.textContent=`${info.model_id||'Operational archive'} · SHA256 ${info.sha256}${info.weights_sha256?' · weights '+info.weights_sha256:''}`;dl.append(dt,dd);}const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent='MRMS inputs';dd.textContent=doc.observation_provenance.map(x=>`${x.path} · ${x.sha256}`).join('; ');dl.append(dt,dd);$('provenance').replaceChildren(dl);render();
    }catch(error){if(current===generation)$('status').textContent=error.message;}}
    for(const id of['init','duration'])$(id).addEventListener('change',()=>{options();select();});$('window').addEventListener('change',select);for(const id of['metric','threshold','cutoff'])$(id).addEventListener('change',render);
    try{runs=validateCatalog(await json(base,'data/unet_comparison_v1/catalog.json'),'five-system');need(runs.length,'No U-Net comparison dates have been published.');fill($('init'),runs.map(r=>[r.initialization,utc(initISO(r.initialization))]),url.searchParams.get('five_init')||url.searchParams.get('init'));const duration=url.searchParams.get('five_duration');if(['6','12','24'].includes(duration))$('duration').value=duration;options();if(windows().some(w=>`${w.start}:${w.end}`===url.searchParams.get('five_window')))$('window').value=url.searchParams.get('five_window');const t=url.searchParams.get('five_threshold');if(THRESHOLDS[Number($('duration').value)].includes(Number(t)))$('threshold').value=t;await select();}catch(error){$('status').textContent=error.message;$('badge').textContent='Comparison unavailable';}
  }
  async function ero(base){
    const $=id=>document.getElementById('unet-'+id);if(!$('product'))return;let runs=[];try{runs=validateCatalog(await json(base,'data/unet_full_v1/ero_catalog.json'),'ero');}catch(_){return;}
    const key='wpc_ero_comparison';let active=false;const defaultCaption=$('caption').textContent;
    function record(){const init=$('init').value.replace(/[-:TZ]/g,'').slice(0,10);const[start,end]=$('window').value.split(':').map(Number);return Number($('duration').value)===24?runs.find(r=>r.initialization===init)?.ero.find(e=>e.status==='PUBLISHED_PRODUCT_READY'&&e.start===start&&e.end===end):null;}
    function update(){const row=record();const present=Array.from($('product').options).find(o=>o.value===key);if(row&&!present){const option=document.createElement('option');option.value=key;option.textContent=`WPC ERO comparison · Day ${row.day}`;$('product').append(option);}if(!row&&present)present.remove();}
    function render(){const row=record();if(!row)return;active=true;$('image').hidden=true;$('empty').hidden=false;$('empty').textContent='Loading the dated WPC comparison…';$('status').textContent='Loading WPC comparison';const path=asset(base,row.image,'products/unet_full_v1/');$('image').onload=()=>{if(!active||$('product').value!==key)return;$('image').hidden=false;$('empty').hidden=true;$('status').textContent='Published WPC comparison';};$('image').onerror=()=>{if(!active)return;$('empty').textContent='The WPC comparison could not be loaded.';$('status').textContent='WPC comparison unavailable';};$('image').src=path;$('image').alt=`U-Net-CSGD and WPC ERO comparison, Day ${row.day}`;$('open').href=path;$('open').hidden=false;$('caption').textContent='WPC ERO describes excessive-rainfall risk; it is a different event from precipitation above 1 inch.';const initial=Date.parse($('init').value);$('validity').textContent=`Initialized ${utc(initial)} · Model valid ${utc(initial+row.start*3600000)} to ${utc(initial+row.end*3600000)} · WPC valid ${utc(row.valid_start_utc)} to ${utc(row.valid_end_utc)} · ${row.coverage==='partial'?'partial model-window coverage':'full model-window coverage'}`;
      $('animation').onload=null;$('animation').onerror=null;$('animation').hidden=true;$('animation').removeAttribute('src');$('animation-empty').hidden=false;$('animation-empty').textContent='This dated WPC comparison is a static panel.';const fragment=document.createDocumentFragment();for(const[label,href]of[['PNG',row.image],['WPC source GeoJSON',row.source],['Timing and source metadata',row.metadata]]){const a=document.createElement('a');a.textContent=label;a.href=asset(base,href,'products/unet_full_v1/');a.target='_blank';a.rel='noopener';fragment.append(a);}$('download-links').replaceChildren(fragment);
    }
    const reset=()=>{active=false;$('caption').textContent=defaultCaption;queueMicrotask(update);};
    $('product').addEventListener('change',event=>{if($('product').value===key){event.stopImmediatePropagation();render();}else reset();},true);
    for(const id of['init','duration','window'])$(id).addEventListener('change',reset);for(const id of['prev','next'])$(id).addEventListener('click',reset);
    new MutationObserver(update).observe($('product'),{childList:true});update();
  }
  function boot(){
    // Step 29 may re-emit its original validation note on a later forecast.
    for(const note of document.querySelectorAll('#unet-validation p'))note.textContent=note.textContent.replace('U-Net has not yet been added to the observation-matched comparison selector.','The observation-matched five-system comparison is above.');
    const base=new URL(document.body.dataset.siteRoot||(document.getElementById('up-init')?'../':'./'),location.href);comparison(base);ero(base);
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={METRICS,IDS,THRESHOLDS,validInit,validateCatalog,asset,values,fmt};
  if(document.readyState!=='complete')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
