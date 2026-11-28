/* Separate controller: preserve the existing GNN and CNN applications. */
'use strict';
(() => {
  const initialURL = new URL(location.href); // Capture before the legacy selector changes model=unet.
  const isUnetURL = url => url.hash.startsWith('#unet-') || (url.searchParams.get('model') === 'unet' && !/^#(?:cnn|forecast-workspace|animations|downloads|method)/.test(url.hash));
  const requestedModel = isUnetURL(initialURL);
  const thresholds = {'6p35':'6.35 mm / 0.25 inch','12p7':'12.7 mm / 0.5 inch','25p4':'25.4 mm / 1 inch','50p8':'50.8 mm / 2 inches','76p2':'76.2 mm / 3 inches','127':'127 mm / 5 inches'};
  const need = (ok, message) => { if (!ok) throw new Error(message); };
  const utc = value => new Date(value).toISOString().slice(0,16).replace('T',' ') + ' UTC';
  const initID = iso => iso.replace(/[-:TZ]/g,'').slice(0,10);
  function label(product, d) {
    if (product === 'expected_precip_mm') return 'Expected precipitation';
    const ari = /^prob_gt_([25])yr_ari$/.exec(product);
    if (ari) return `Probability above local ${ari[1]}-year ${d}-hour ARI`;
    const fixed = /^prob_gt_(.+)_mm$/.exec(product);
    return fixed && thresholds[fixed[1]] ? `Probability above ${thresholds[fixed[1]]}` : product;
  }
  function validateCatalog(doc) {
    need(doc.schema_version === 1 && doc.model_id === 'hrrr_unet_csgd' && Array.isArray(doc.runs), 'Unsupported U-Net catalog.');
    const seen = new Set();
    for (const run of doc.runs) {
      need(/^\d{4}-\d{2}-\d{2}T(00|06|12|18):00:00Z$/.test(run.init_utc) && Number.isFinite(Date.parse(run.init_utc)) && new Date(run.init_utc).toISOString()===run.init_utc.replace('Z','.000Z') && !seen.has(run.init_utc), 'Invalid or duplicate U-Net initialization.');
      seen.add(run.init_utc);
      need(Array.isArray(run.entries) && run.entries.length === 145, 'Incomplete U-Net forecast cycle.');
      for (const row of run.entries) need([6,12,24].includes(row.duration_hours) && row.lead_end_hours-row.lead_start_hours === row.duration_hours && row.lead_end_hours <= 48 && row.image && row.animation && Array.isArray(row.downloads), 'Invalid U-Net forecast entry.');
    }
    return doc.runs.slice().sort((a,b)=>b.init_utc.localeCompare(a.init_utc));
  }
  // Event order matters: the legacy popstate handler defaults unknown models to GNN.
  function restoreRoute() {
    const target = new URL(location.href);
    queueMicrotask(() => { if (isUnetURL(target)) chooseUnet(target); else resetUnetChoice(); });
  }
  window.addEventListener('popstate', restoreRoute);
  window.addEventListener('hashchange', restoreRoute);
  const $ = id => document.getElementById('unet-'+id);
  function resetUnetChoice() { document.querySelectorAll('[data-unet-choice]').forEach(b=>b.setAttribute('aria-pressed','false')); }
  function chooseLegacy(button) {
    resetUnetChoice();
    const url=new URL(location.href);
    if(/^#(?:unet-|cnn|forecast-workspace|animations|downloads|method)/.test(url.hash)){
      const model=button.dataset.cnnFullChoice || button.dataset.weatherModel;
      url.hash=model==='cnn'?'cnn24-forecast':'forecast-workspace';history.replaceState(null,'',url);
    }
  }
  function chooseUnet(route) {
    document.querySelectorAll('[data-weather-only]').forEach(el=>{el.hidden=el.dataset.weatherOnly !== 'unet';});
    document.querySelectorAll('[data-cnn-full-choice],[data-weather-model]').forEach(b=>b.setAttribute('aria-pressed','false'));
    document.querySelectorAll('[data-unet-choice]').forEach(b=>b.setAttribute('aria-pressed','true'));
    const status=document.getElementById('weather-model-status');
    if (status) status.textContent='U-Net-CSGD selected · Choose a 6-, 12-, or 24-hour forecast below.';
    const url = new URL(route || location.href);url.searchParams.set('model','unet');
    if (url.hash && !url.hash.startsWith('#unet-') && url.hash !== '#model-selector') url.hash='unet-maps';
    history.replaceState(null,'',url);
  }
  async function getJSON(base,path) {
    const response=await fetch(new URL(path,base).href,{cache:'no-cache'});
    need(response.ok,'The U-Net catalog is temporarily unavailable.');return response.json();
  }
  async function validation(base) {
    const target=$('validation-rows');if(!target)return;
    try {
      const doc=await getJSON(base,'data/unet_full_v1/validation.json');
      need(doc.evaluation === '2024 validation' && doc.operational_verification === false, 'Validation provenance is missing.');
      const fragment=document.createDocumentFragment();
      need(Array.isArray(doc.durations) && doc.durations.length>0,'Saved validation scores are missing.');
      for(const item of doc.durations){
        need([6,12,24].includes(item.duration_hours) && Number.isFinite(item.unet_crps_mm) && item.unet_crps_mm>0 && Number.isFinite(item.cnn_crps_mm) && item.cnn_crps_mm>0 && Number.isInteger(item.best_epoch),'Invalid saved validation scores.');
        const tr=document.createElement('tr');
        const gain=100*(item.cnn_crps_mm-item.unet_crps_mm)/item.cnn_crps_mm;
        for(const value of [`${item.duration_hours}-hour`,item.unet_crps_mm.toFixed(6),item.cnn_crps_mm.toFixed(6),`${gain.toFixed(2)}%`,String(item.best_epoch)]){const td=document.createElement('td');td.textContent=value;tr.append(td);}
        fragment.append(tr);
      }
      target.replaceChildren(fragment);$('validation-status').textContent=`Saved reports for ${doc.durations.length} accumulation durations loaded. Scores are validation results.`;
    }catch(error){$('validation-status').textContent=error.message;}
  }
  async function boot() {
    const base=new URL(document.body.dataset.siteRoot || ($('validation-rows')?'../':'./'),location.href);
    validation(base);
    const root=document.getElementById('unet-workspace');if(!root)return;
    document.querySelectorAll('[data-unet-choice]').forEach(b=>b.addEventListener('click',()=>chooseUnet()));
    document.querySelectorAll('[data-cnn-full-choice],[data-weather-model]').forEach(b=>b.addEventListener('click',()=>chooseLegacy(b)));
    if(requestedModel)chooseUnet(initialURL);
    let runs=[],version=0;
    const controls=['init','duration','window','product'];
    const selectedRun=()=>runs.find(x=>x.init_utc===$('init').value);
    const entries=()=>selectedRun()?.entries.filter(x=>x.duration_hours===Number($('duration').value)) || [];
    function fill(select,items,old) {
      const fragment=document.createDocumentFragment();
      for(const [value,text] of items){const opt=document.createElement('option');opt.value=value;opt.textContent=text;fragment.append(opt);}
      select.replaceChildren(fragment);select.disabled=!items.length;
      select.value=items.some(x=>x[0]===old)?old:(items[0]?.[0] || '');
    }
    function options() {
      const rows=entries(),d=Number($('duration').value),oldWindow=$('window').value,oldProduct=$('product').value;
      const windows=[...new Set(rows.map(x=>`${x.lead_start_hours}:${x.lead_end_hours}`))].sort((a,b)=>Number(a.split(':')[0])-Number(b.split(':')[0]));
      fill($('window'),windows.map(x=>{const [a,b]=x.split(':').map(Number);return[x,`f${String(a).padStart(2,'0')}–f${String(b).padStart(2,'0')}`];}),oldWindow);
      const [start,end]=$('window').value.split(':').map(Number);
      const products=[...new Set(rows.filter(x=>x.lead_start_hours===start&&x.lead_end_hours===end).map(x=>x.product))];
      fill($('product'),products.map(x=>[x,label(x,d)]),oldProduct);
    }
    function productURL(path) {
      need(typeof path==='string' && /^products\/unet_full_v1\/[0-9]{10}\/(6|12|24)h\/[a-f0-9]{16}\//.test(path) && !path.split('/').some(x=>x==='.'||x==='..') && !/[?#%\\]/.test(path), 'Invalid U-Net product path.');
      return new URL(path,base).href; // The site's archive router pins this to the deployed Git revision.
    }
    function render() {
      const run=selectedRun(),[start,end]=$('window').value.split(':').map(Number),product=$('product').value;
      const row=entries().find(x=>x.lead_start_hours===start&&x.lead_end_hours===end&&x.product===product);
      const current=++version;
      $('image').hidden=true;$('animation').hidden=true;$('open').hidden=true;$('download-links').replaceChildren();
      $('prev').disabled=$('window').selectedIndex<=0;$('next').disabled=$('window').selectedIndex<0||$('window').selectedIndex===$('window').options.length-1;
      if(!row){$('empty').hidden=false;$('empty').textContent='No published product matches this selection.';return;}
      const d=row.duration_hours,title=label(product,d),validStart=new Date(Date.parse(run.init_utc)+start*3600000),validEnd=new Date(Date.parse(run.init_utc)+end*3600000);
      $('validity').textContent=`Initialized ${utc(run.init_utc)} · Valid ${utc(validStart)} to ${utc(validEnd)}`;
      $('summary').textContent=`${d}-hour accumulation · forecast hours ${start}–${end}`;
      $('empty').hidden=false;$('empty').textContent='Loading the published map…';$('status').textContent='Loading map';
      $('image').onload=()=>{if(current!==version)return;$('image').hidden=false;$('empty').hidden=true;$('status').textContent='Published map';};
      $('image').onerror=()=>{if(current!==version)return;$('image').hidden=true;$('empty').hidden=false;$('empty').textContent='This map could not be loaded. Try again after the deployment finishes.';$('status').textContent='Map unavailable';};
      $('image').alt=`U-Net-CSGD ${title}, ${utc(run.init_utc)}, forecast hours ${start}–${end}`;$('image').src=productURL(row.image);
      $('open').href=productURL(row.image);$('open').hidden=false;
      $('animation-empty').hidden=false;$('animation-empty').textContent='Loading the animation…';
      $('animation').onload=()=>{if(current!==version)return;$('animation').hidden=false;$('animation-empty').hidden=true;};
      $('animation').onerror=()=>{if(current!==version)return;$('animation').hidden=true;$('animation-empty').hidden=false;$('animation-empty').textContent='The animation could not be loaded.';};
      $('animation').alt=`U-Net-CSGD ${title}, ${d}-hour windows through forecast hour 48`;$('animation').src=productURL(row.animation);
      for(const item of row.downloads){const a=document.createElement('a');a.textContent=item.label;a.href=productURL(item.href);a.target='_blank';a.rel='noopener';$('download-links').append(a);}
      if(document.querySelector('[data-unet-choice][aria-pressed="true"]')){const url=new URL(location.href);url.searchParams.set('init',initID(run.init_utc));history.replaceState(null,'',url);}
    }
    for(const id of controls)$(id).addEventListener('change',()=>{options();render();});
    for(const [id,offset] of [['prev',-1],['next',1]])$(id).addEventListener('click',()=>{const index=$('window').selectedIndex+offset;if(index>=0&&index<$('window').options.length){$('window').selectedIndex=index;options();render();}});
    try{
      runs=validateCatalog(await getJSON(base,'data/unet_full_v1/run_catalog.json'));
      need(runs.length,'No complete U-Net cycle has been published yet.');
      const requested=initialURL.searchParams.get('init');
      const requestedRun=runs.find(x=>initID(x.init_utc)===requested);
      fill($('init'),runs.map(x=>[x.init_utc,utc(x.init_utc)]),requestedRun?.init_utc);
      options();render();
    }catch(error){$('empty').hidden=false;$('empty').textContent=error.message;$('status').textContent='Forecasts unavailable';}
  }
  // Expose only pure helpers to the local Node regression harness.
  if(typeof module!=='undefined'&&module.exports)module.exports={validateCatalog,label,isUnetURL,initID};
  if(document.readyState!=='complete')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
