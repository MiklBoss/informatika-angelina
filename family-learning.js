/* Shared learning client. No game keys, award amounts or Google credentials are sent by apps. */
(() => {
  'use strict';
  const c=window.FAMILY_LEARNING_APP;
  if(!c||!c.app_id||!c.child_id)throw Error('Missing learning app configuration');
  const database='family-learning-'+c.app_id+'-v1', server='https://206.189.13.109.sslip.io/learning';
  let connection=null,flight=null,panel,notice,writeError=false,syncAgain=false;
  const opened=new Promise((resolve,reject)=>{
    const r=indexedDB.open(database,1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('events',{keyPath:'event_id'});r.result.createObjectStore('settings');};
    r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
    r.onerror=r.onblocked=()=>reject(Error('storage_unavailable'));
  });
  opened.catch(()=>{});
  async function local(name,mode,operation){const db=await opened;return new Promise((resolve,reject)=>{
    const tx=db.transaction(name,mode),r=operation(tx.objectStore(name));let result;
    r.onsuccess=()=>result=r.result;
    tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(Error('local_write_failed'));
  });}
  const all=()=>local('events','readonly',s=>s.getAll());
  const put=row=>local('events','readwrite',s=>s.put(row));
  const setting=(key,value)=>value===undefined?local('settings','readonly',s=>s.get(key)):local('settings','readwrite',s=>s.put(value,key));
  const ready=setting('connection').then(v=>{connection=v||null;}).catch(()=>{writeError=true;});
  async function api(path,body,conn=connection){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
    try{
      const response=await fetch((conn?.url||server)+'/'+path,{method:body===undefined?'GET':'POST',credentials:'omit',cache:'no-store',signal:abort.signal,
        headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(conn?.token?{Authorization:'Bearer '+conn.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
      const data=await response.json();
      if(!response.ok){const error=Error('HTTP '+response.status);error.status=response.status;throw error;}
      return data;
    }finally{clearTimeout(timer);}
  }
  async function status(){if(!notice)return;try{
    const rows=await all(),pending=rows.filter(r=>r.status==='pending').length,failed=rows.filter(r=>r.status==='failed').length;
    notice.textContent=writeError?'Ergebnis noch nicht sicher gespeichert. Bitte erneut versuchen.':
      (!connection?'Noch nicht mit dem Familienprofil verbunden. ':c.child_name+' ist verbunden. ')+
      (pending?pending+' Ergebnisse warten auf Übertragung. ':'Alle gespeicherten Ergebnisse sind übertragen. ')+
      (failed?'Verbindung prüfen: '+failed+' Ergebnisse bleiben sicher auf diesem Gerät. ':'')+
      (!navigator.onLine?'Du bist offline. Neue Ergebnisse werden später gesendet.':'');
  }catch{notice.textContent='Der Gerätespeicher ist nicht verfügbar. Dieses Ergebnis ist noch nicht sicher gespeichert.';}}
  async function refresh(){if(!connection||!navigator.onLine)return;try{
    const device=await api('v1/device');connection={...connection,...device};await setting('connection',connection);
    const xp=await api('v1/my-xp'),delivery=xp.game_delivery;
    const target=panel?.querySelector('[data-xp]');
    if(target)target.textContent='Bestätigte Lern-XP: '+xp.total+'. '+(delivery?.enabled?
      'An die Familienwelt übertragene Belohnungen: '+delivery.delivered+'. Noch unterwegs: '+delivery.pending+'.':
      'Die Verbindung zur Familienwelt wird noch eingerichtet.');
  }catch{ /* Existing connection and unsent events remain intact. */ }}
  async function sendPending(){await ready;if(!connection||!navigator.onLine)return status();
    for(const row of await all()){
      if(row.status!=='pending'||row.next_at>Date.now())continue;
      if(row.event.app_id!==c.app_id||row.event.child_id!==c.child_id)continue;
      try{
        const ack=await api('v1/events',row.event);
        if(ack.event_id!==row.event_id||!Number.isFinite(Date.parse(ack.received_at)))throw Error('invalid_ack');
        row.status='synced';row.received_at=ack.received_at;row.error=null;await put(row);
      }catch(e){row.retries++;row.error=e.status?'HTTP '+e.status:'network_or_ack_error';
        if(e.status>=400&&e.status<500&&e.status!==429)row.status='failed';
        row.next_at=Date.now()+Math.min(300000,2000*2**Math.min(row.retries,7));await put(row);
        if(e.status===401)break;
      }
    }
    await refresh();await status();
  }
  function flush(again=false){
    if(flight){if(again===true)syncAgain=true;return flight;}
    flight=sendPending().catch(()=>{writeError=true;status();}).finally(()=>{
      flight=null;if(syncAgain){syncAgain=false;flush();}
    });return flight;
  }
  async function wake(){
    await ready;if(!navigator.onLine)return status();
    try{
      for(const row of await all())if(row.status==='pending'&&row.next_at>Date.now()){row.next_at=0;await put(row);}
      return flush(true);
    }catch{writeError=true;await status();}
  }
  function beginUnit(unit){return {event_id:crypto.randomUUID(),attempt_id:crypto.randomUUID(),lesson_id:unit,xp_epoch:connection?.xp_epoch||null};}
  async function completeUnit(attempt,evidence){
    if(!attempt||!evidence.length)return;
    // Freeze the first submitted payload. Retries reuse both IDs and the exact content.
    if(!attempt.event)attempt.event={schema_version:2,event_id:attempt.event_id,attempt_id:attempt.attempt_id,lesson_id:attempt.lesson_id,
      xp_epoch:attempt.xp_epoch,child_id:c.child_id,app_id:c.app_id,material_version:c.material_version,
      event_type:'lesson_completed',device_time:new Date().toISOString(),evidence:evidence.map(x=>({...x})),
      result:{task_count:evidence.length,answer_count:evidence.length,independent_correct:evidence.filter(x=>x.choice_id===0).length,
        hints:evidence.reduce((n,x)=>n+(x.hints||0),0),completed:true,active_seconds:null}};
    try{
      if(!await local('events','readonly',s=>s.get(attempt.event_id)))await put({event_id:attempt.event_id,event:attempt.event,status:'pending',retries:0,next_at:0,error:null});
      writeError=false;await status();flush(true);
    }catch{writeError=true;await status();throw Error('Ergebnis noch nicht sicher gespeichert. Bitte erneut versuchen.');}
  }
  function proof(question,correct,hints=0){return {question_id:question,variant_id:'v1',choice_id:correct?0:1,hints};}
  function record(attempt,evidence){return completeUnit(attempt,evidence).catch(error=>{if(notice)notice.textContent=error.message;});}
  async function requireMastery(topic){await ready;if(!connection||!navigator.onLine)throw Error('Bitte zuerst verbinden und alle Lektionen synchronisieren.');
    const result=await api('v1/requirements?topic='+encodeURIComponent(topic));
    if(!result.ready)throw Error('Zuerst alle Lektionen dieses Themas abschließen und synchronisieren.');
  }
  const masteryRegistrations=[];
  function addMastery(topic,name,generate){masteryRegistrations.push({topic,name,generate});if(panel)renderMastery(masteryRegistrations.at(-1));}
  function renderMastery({topic,name,generate}){
    const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Thema beherrschen: '+name;
    const note=document.createElement('p');note.textContent='Erst die Lektionen abschließen. Danach: 10 neue Aufgaben ohne Hilfen. Ab 80 % erhältst du einmalig 20 Familien-XP.';
    const start=document.createElement('button');start.textContent='Verständnis prüfen';start.type='button';
    const output=document.createElement('div');details.append(summary,note,start,output);panel.append(details);
    start.onclick=async()=>{start.disabled=true;try{
      await requireMastery(topic);const questions=generate(),attempt=beginUnit(c.mastery_units[topic]),form=document.createElement('form');
      output.replaceChildren(form);
      for(const [index,q] of questions.entries()){
        const group=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=(index+1)+'. '+q.prompt;group.append(legend);
        if(q.options){
          for(const {label,value} of q.options.map((label,value)=>({label,value})).sort(()=>Math.random()-.5)){
            const labelNode=document.createElement('label'),input=document.createElement('input');input.type='radio';input.name='q'+index;input.value=String(value);input.required=true;
            labelNode.append(input,document.createTextNode(' '+label+' '));group.append(labelNode);
          }
        }else{const input=document.createElement('input');input.name='q'+index;input.required=true;input.setAttribute('aria-label',q.prompt);input.autocomplete='off';group.append(input);}
        form.append(group);
      }
      const submit=document.createElement('button');submit.textContent='Prüfung abgeben';form.append(submit);
      form.onsubmit=event=>{event.preventDefault();const evidence=questions.map((q,i)=>proof(q.id,q.check?q.check(form.elements['q'+i].value):Number(form.elements['q'+i].value)===0));
        record(attempt,evidence);form.querySelectorAll('input,button').forEach(x=>x.disabled=true);const result=document.createElement('p');
        result.textContent=evidence.filter(x=>x.choice_id===0).length+' von '+questions.length+' richtig. Du kannst später mit neuen Aufgaben erneut üben.';output.append(result);};
    }catch(error){output.textContent=error.message;}finally{start.disabled=false;}};
  }
  async function init(){
    const shell=document.createElement('aside');shell.className='family-learning-profile';shell.style.cssText='max-width:970px;margin:8px auto;color:#41515d;font:16px/1.5 system-ui';
    const disclosure=document.createElement('details');disclosure.innerHTML='<summary style="cursor:pointer;padding:6px 10px">Familienprofil</summary>';
    panel=document.createElement('div');panel.className='family-learning-panel';panel.style.cssText='padding:14px;border:1px solid #d5dce1;border-radius:10px;background:#fff;color:#263842';
    panel.innerHTML='<strong></strong><p data-auto>Automatische Synchronisierung: Ergebnisse werden nach jeder abgeschlossenen Lektion selbstständig gesendet. Offline bleiben sie gespeichert und werden beim nächsten Öffnen mit Internet übertragen. Du musst nichts drücken.</p><p data-status role="status" aria-live="polite"></p><p data-xp></p><details><summary>Familienprofil verbinden · für Eltern</summary><p>Verwende den einmaligen Code aus der Elternseite. Der Code gilt nur für dieses Kind und dieses Fach.</p><form><label>Verbindungscode <input name="code" required autocomplete="off" autocapitalize="off" spellcheck="false"></label> <button>Verbinden</button></form><p data-error role="alert"></p><p>Ergebnisse bleiben auch offline auf diesem Gerät. Vor dem Löschen von Browserdaten bitte die automatische Übertragung abwarten.</p><button type="button" data-sync>Übertragung erneut versuchen · für Eltern</button> <button type="button" data-export>Ergebnisse und Lernstand sichern</button></details>';
    panel.querySelector('strong').textContent='Familienprofil: '+c.child_name+' · '+c.name;
    disclosure.append(panel);shell.append(disclosure);(document.querySelector('main')||document.body).prepend(shell);notice=panel.querySelector('[data-status]');
    for(const registration of masteryRegistrations)renderMastery(registration);
    panel.querySelector('form').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;
      try{const paired=await api('v1/pair',{code:form.elements.code.value.trim()},{url:server});
        if(paired.child_id!==c.child_id||paired.app_id!==c.app_id)throw Error('Code gehört zu einem anderen Kind oder Fach.');
        connection={url:server,...paired};await setting('connection',connection);form.reset();panel.querySelector('[data-error]').textContent='Verbunden.';
        for(const row of await all())if(row.status==='failed'){row.status='pending';row.next_at=0;await put(row);}await flush();
      }catch(e){panel.querySelector('[data-error]').textContent=e.status===401?'Code abgelaufen oder bereits verwendet. Bitte neuen Code holen.':e.message;}
      finally{button.disabled=false;await status();}};
    panel.querySelector('[data-sync]').onclick=async()=>{for(const row of await all())if(row.status!=='synced'){row.status='pending';row.next_at=0;await put(row);}await flush();};
    panel.querySelector('[data-export]').onclick=async()=>{
      const progress={};for(const key of c.progress_keys||[])progress[key]=localStorage.getItem(key);
      const snapshot={kind:'family-learning-backup',v:1,app_id:c.app_id,child_id:c.child_id,events:await all(),progress,created_at:new Date().toISOString()};
      const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot)],{type:'application/json'})),a=document.createElement('a');
      a.href=url;a.download=c.app_id+'-sicherung.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    await ready;await status();wake();setInterval(flush,15000);
    addEventListener('online',wake);addEventListener('pageshow',wake);addEventListener('focus',wake);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();});
  }
  window.FamilyLearning={ready,beginUnit,completeUnit,record,proof,flush,requireMastery,addMastery};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
