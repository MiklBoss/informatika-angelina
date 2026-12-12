/* QR camera stays inside this app's storage context, including iPhone Home Screen apps.
 * Decoder: locally bundled jsQR 1.4.0, Apache-2.0. No video or images leave the device. */
(() => {
  'use strict';
  let loading,active=false;
  const decoder=()=>window.jsQR?Promise.resolve():loading||(loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='./vendor/jsQR-1.4.0.js';
    script.onload=()=>resolve();script.onerror=()=>{loading=null;script.remove();reject(Error('QR-Kamera noch nicht verfügbar. Bitte mit Internet erneut öffnen.'));};document.head.append(script);
  }));
  function codeFromLink(text){
    let url;try{url=new URL(text);}catch{throw Error('Bitte den Familiengeräte-QR von der Elternseite scannen.');}
    const code=new URLSearchParams(url.hash.slice(1)).get('fc_code');
    if(url.origin!=='https://miklboss.github.io'||url.pathname!==(window.FAMILY_LEARNING_APP.child_id==='angelina'?'/biologie-angelina/':'/mathematik-svetlana/')||!code||! /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code))
      throw Error('Bitte den Geräte-QR für '+window.FAMILY_LEARNING_APP.child_name+' scannen.');
    return code;
  }
  async function scan(connect){
    if(active)return;active=true;
    const dlg=document.createElement('dialog'),title=document.createElement('h2'),video=document.createElement('video'),message=document.createElement('p'),close=document.createElement('button'),canvas=document.createElement('canvas');
    let stream,closed=false,frame=0,last='',lastAt=0;
    title.textContent='Familien-QR scannen';message.textContent='Den Geräte-QR auf der Elternseite anzeigen und die Kamera darauf richten. Danach verbindet sich diese App automatisch.';
    message.setAttribute('role','status');video.autoplay=true;video.muted=true;video.playsInline=true;video.setAttribute('playsinline','');video.style.cssText='display:block;width:100%;max-width:480px';
    close.textContent='Schließen';close.type='button';close.onclick=()=>dlg.close();dlg.style.cssText='max-width:min(94vw,520px);border:1px solid #d5dce1;border-radius:12px;padding:18px';dlg.append(title,video,message,close);document.body.append(dlg);dlg.showModal();
    const stop=()=>{if(closed)return;closed=true;cancelAnimationFrame(frame);stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;active=false;dlg.remove();};
    dlg.addEventListener('close',stop,{once:true});
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&!closed)dlg.close();},{signal:(()=>{const abort=new AbortController();dlg.addEventListener('close',()=>abort.abort(),{once:true});return abort.signal;})()});
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Die Kamera ist hier nicht verfügbar. Bitte diese App über HTTPS öffnen.');
      // Start on the user click, before loading the decoder, to retain camera user activation.
      const camera=navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      const decoding=decoder();decoding.catch(()=>{});
      stream=await camera;if(closed){stream.getTracks().forEach(t=>t.stop());return;}
      await decoding;if(closed)return;video.srcObject=stream;await video.play();
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      async function tick(now){
        if(closed)return;
        try{
          if(video.readyState>=2&&video.videoWidth&&now-lastAt>=180){
            lastAt=now;canvas.width=Math.min(720,video.videoWidth);canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);
            ctx.drawImage(video,0,0,canvas.width,canvas.height);const image=ctx.getImageData(0,0,canvas.width,canvas.height),found=window.jsQR(image.data,image.width,image.height);
            if(found&&found.data!==last){
              last=found.data;const code=codeFromLink(found.data);message.textContent='Verbindung wird hergestellt …';
              await connect(code);if(!closed)dlg.close();return;
            }
          }
        }catch(error){message.textContent=error.status===401?'QR-Code abgelaufen. Bitte einen neuen QR-Code auf der Elternseite anzeigen.':error.message;}
        if(!closed)frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }catch(error){stream?.getTracks().forEach(t=>t.stop());if(!closed)message.textContent=error.name==='NotAllowedError'?'Bitte den Kamerazugriff für diese App erlauben. Deine gespeicherten Ergebnisse bleiben erhalten.':error.message;}
  }
  window.FamilyQR={scan};
})();
/* Shared learning client v3. No game keys, award amounts or Google credentials are sent by apps.
 * v3 (family device connection): one short code connects a child's device to ALL of the child's apps on this
 * site. The device key is kept once per browser storage ('family-connect-v1', shared by every app on
 * miklboss.github.io) and copied into each app's own 'connection' the first time the app opens. Existing
 * subject keys are retained when a matching shared device key takes over. Delivery, queue format, event IDs and XP rules are unchanged. */
(() => {
  'use strict';
  const c=window.FAMILY_LEARNING_APP;
  if(!c||!c.app_id||!c.child_id)throw Error('Missing learning app configuration');
  const database='family-learning-'+c.app_id+'-v1', server='https://206.189.13.109.sslip.io/learning', SDK='fl-3';
  let heading,connection=null,flight=null,panel,notice,writeError=false,syncAgain=false,reported='',reportedAt=0,family=null,scanButton,pairError='';
  const rememberCode=code=>{try{if(code)sessionStorage.setItem('family-connect-code:'+c.child_id,code);else sessionStorage.removeItem('family-connect-code:'+c.child_id);}catch{}};
  // A one-time family code from the parents' QR link (#fc_code=…): taken out of the address at once.
  let familyCode=null;
  try{const f=new URLSearchParams(location.hash.slice(1));familyCode=f.get('fc_code');
    if(familyCode){f.delete('fc_code');const rest=f.toString();history.replaceState(history.state,'',location.pathname+location.search+(rest?'#'+rest:''));}
    else familyCode=sessionStorage.getItem('family-connect-code:'+c.child_id);}catch{}
  // Site-wide store of the family device key (same origin = all learning apps of this family).
  const shared=new Promise((resolve,reject)=>{
    const r=indexedDB.open('family-connect-v1',1);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('kv'))r.result.createObjectStore('kv');};
    r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
    r.onerror=r.onblocked=()=>reject(Error('storage_unavailable'));
  });
  shared.catch(()=>{});
  async function sharedKv(key,value){const db=await shared;return new Promise((resolve,reject)=>{
    const tx=db.transaction('kv',value===undefined?'readonly':'readwrite'),s=tx.objectStore('kv');
    const r=value===undefined?s.get(key):value===null?s.delete(key):s.put(value,key);let out;
    r.onsuccess=()=>out=r.result;tx.oncomplete=()=>resolve(out);tx.onerror=tx.onabort=()=>reject(Error('local_write_failed'));
  });}
  const platform=()=>{const u=navigator.userAgent||'';return /iPhone|iPad/.test(u)?'iPhone':/Android/.test(u)?'Android':/Windows/.test(u)?'Windows':/Mac OS X/.test(u)?'Mac':'other';};
  const browser=()=>{const u=navigator.userAgent||'';return navigator.standalone||matchMedia('(display-mode: standalone)').matches?'App':/Edg\//.test(u)?'Edge':/Firefox|FxiOS/.test(u)?'Firefox':/CriOS|Chrome\//.test(u)?'Chrome':/Safari\//.test(u)?'Safari':'';};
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
  // An existing subject key stays usable until a matching device key is available.
  async function adoptFamily(){
    family=await sharedKv('device:'+c.child_id).catch(()=>null)||null;
    if(!family?.token||family.child_id!==c.child_id||family.url!==server||family.scope!=='device'||
      family.token===connection?.token||!family.apps?.some(a=>a.app_id===c.app_id))return;
    if(connection&&connection.scope!=='device')await setting('legacy_connection',connection);
    connection={url:server,token:family.token,child_id:family.child_id,app_id:c.app_id,xp_epoch:family.xp_epoch||null,
      scope:'device',device_id:family.device_id,apps:family.apps||[]};
    await setting('connection',connection);
    // Older biology clients marked expired credentials as failed instead of pending.
    for(const row of await all()){
      if(row.status==='failed'&&row.error?.startsWith('HTTP 401')&&row.event.child_id===c.child_id&&row.event.app_id===c.app_id){
        row.status='pending';row.next_at=0;await put(row);
      }
    }
  }
  async function redeemFamilyCode(code){
    const paired=await api('v1/pair',{code:code.trim(),name:[platform(),browser()].filter(Boolean).join(' · '),platform:platform()},{url:server});
    if(paired.scope==='device'){
      if(paired.child_id!==c.child_id)throw Error('Dieser Familiencode gehört zu einem anderen Kind.');
      await sharedKv('device:'+c.child_id,{url:server,...paired});
      await adoptFamily();
    }else{
      if(paired.child_id!==c.child_id||paired.app_id!==c.app_id)throw Error('Code gehört zu einem anderen Kind oder Fach.');
      connection={url:server,...paired};await setting('connection',connection);
    }
    for(const row of await all())if(row.status==='failed'){row.status='pending';row.next_at=0;await put(row);}
  }
  const ready=setting('connection').then(async v=>{// Never send a saved credential or result to a custom or obsolete server.
    connection=v?.url===server&&v.token&&v.child_id===c.child_id&&v.app_id===c.app_id?v:null;
    if(v&&!connection)await setting('previous_connection',v);
    await adoptFamily();
    if(familyCode){rememberCode(familyCode);try{await redeemFamilyCode(familyCode);rememberCode(null);familyCode=null;}
      catch(e){pairError=e.status===401?'Der QR-Code ist abgelaufen oder bereits verwendet. Bitte auf der Elternseite einen neuen QR-Code anzeigen.':'Verbindung noch nicht möglich. Der Code bleibt für den nächsten Versuch gespeichert.';if(e.status&&e.status!==429&&e.status<500){rememberCode(null);familyCode=null;}}}
  }).catch(()=>{writeError=true;});
  async function api(path,body,conn=connection){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
    try{
      const response=await fetch(server+'/'+path,{redirect:'error',method:body===undefined?'GET':'POST',credentials:'omit',cache:'no-store',signal:abort.signal,
        keepalive:document.visibilityState==='hidden'&&body!==undefined, // page closing: let the browser finish sending
        headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(conn?.token?{Authorization:'Bearer '+conn.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
      const data=await response.json();
      if(!response.ok){const error=Error('HTTP '+response.status);error.status=response.status;throw error;}
      return data;
    }finally{clearTimeout(timer);}
  }
  async function status(){if(!notice)return;try{
    if(scanButton){scanButton.hidden=connection?.scope==='device';scanButton.style.display=scanButton.hidden?'none':'';}
    const rows=await all(),pending=rows.filter(r=>r.status==='pending').length,failed=rows.filter(r=>r.status==='failed').length;
    heading.textContent='Familienprofil · '+(writeError?'Speicher prüfen':!connection?'Nicht verbunden':connection.scope==='device'?'Familiengerät verbunden':'Fach verbunden')+
      (!navigator.onLine?' · Offline':'')+(pending?' · '+pending+' ausstehend':'')+(failed?' · '+failed+' prüfen':'');
    notice.textContent=writeError?'Ergebnis noch nicht sicher gespeichert. Bitte erneut versuchen.':
      (!connection?'Noch nicht mit dem Familienprofil verbunden. ':c.child_name+(connection.scope==='device'?' ist über das Familiengerät verbunden. ':' ist verbunden. '))+
      (pending?pending+' ausstehend. ':failed?'':rows.length?'Alle gespeicherten Ergebnisse sind übertragen. ':'Noch keine Ergebnisse. ')+
      (failed?'Verbindung prüfen: '+failed+' Ergebnisse bleiben sicher auf diesem Gerät. ':'')+
      (!navigator.onLine?'Du bist offline. Neue Ergebnisse werden später gesendet.':'');
  }catch{notice.textContent='Der Gerätespeicher ist nicht verfügbar. Dieses Ergebnis ist noch nicht sicher gespeichert.';}}
  async function refresh(){if(!connection||!navigator.onLine)return;try{
    const current=connection;
    const device=await api('v1/device').catch(async e=>{if(e.status===401&&current===connection)await dropConnection();throw e;});
    if(current!==connection)return;
    connection={...connection,...device};await setting('connection',connection);
    if(connection.scope==='device'&&family&&family.token===connection.token)await sharedKv('device:'+c.child_id,{...family,xp_epoch:device.xp_epoch,apps:device.apps||family.apps}).catch(()=>{});
    const list=panel?.querySelector('[data-apps]'),others=(connection.apps||[]).filter(a=>a.app_id!==c.app_id&&a.url);
    if(list){list.replaceChildren();if(others.length){list.append('Weitere Apps: ');others.forEach((a,i)=>{const link=document.createElement('a');link.href=a.url;link.textContent=a.name;list.append(...(i?[' · ',link]:[link]));});}}
    const xp=await api('v1/my-xp'),delivery=xp.game_delivery;
    const target=panel?.querySelector('[data-xp]');
    if(target)target.textContent='Bestätigte Lern-XP: '+xp.total+'. '+(delivery?.enabled?
      'An die Familienwelt übertragene Belohnungen: '+delivery.delivered+'. Noch unterwegs: '+delivery.pending+'.':
      'Die Verbindung zur Familienwelt wird noch eingerichtet.');
  }catch{ /* Existing connection and unsent events remain intact. */ }}
  async function sendPending(){await ready;await adoptFamily();if(!connection||!navigator.onLine)return status();
    for(const row of (await all()).sort((a,b)=>a.event.device_time.localeCompare(b.event.device_time))){
      if(row.status!=='pending')continue;
      if(row.next_at>Date.now())break;
      if(row.event.app_id!==c.app_id||row.event.child_id!==c.child_id)continue;
      const sending=connection;
      try{
        const ack=await api('v1/events',row.event);
        if(ack.event_id!==row.event_id||!Number.isFinite(Date.parse(ack.received_at)))throw Error('invalid_ack');
        row.status='synced';row.received_at=ack.received_at;row.error=null;await put(row);
      }catch(e){row.retries++;row.error=e.status?'HTTP '+e.status:'network_or_ack_error';
        if(e.status>=400&&e.status<500&&e.status!==429&&e.status!==401)row.status='failed';
        row.next_at=Date.now()+Math.min(300000,2000*2**Math.min(row.retries,7));await put(row);
        if(e.status===401&&connection===sending)await dropConnection();
        if(row.status==='pending')break;
      }
    }
    await refresh();await status();await report();
  }
  // Key revoked or expired: the result stays pending; a family key (if any) takes over, else the app asks to connect.
  async function dropConnection(){
    const old=connection;connection=null;await setting('connection',null);
    if(old?.scope==='device'){const f=await sharedKv('device:'+c.child_id).catch(()=>null);if(f&&f.token===old.token)await sharedKv('device:'+c.child_id,null).catch(()=>{});family=null;}
    await adoptFamily();
    if(connection)for(const row of await all())if(row.status==='pending'){row.next_at=0;await put(row);}
  }
  // Tell the parents' device list how many results still wait on this device (only for family keys).
  async function report(){if(connection?.scope!=='device'||!navigator.onLine)return;try{
    const rows=await all(),pending=rows.filter(r=>r.status==='pending').length,failed=rows.filter(r=>r.status==='failed').length,sig=pending+'/'+failed;
    if(sig===reported&&Date.now()-reportedAt<600000)return;
    await api('v1/device-state',{app_id:c.app_id,pending,failed,sdk:SDK});reported=sig;reportedAt=Date.now();
  }catch{}}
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
    if(navigator.onLine)navigator.serviceWorker?.getRegistration().then(registration=>registration?.update()).catch(()=>{});
    const shell=document.createElement('aside');shell.className='family-learning-profile';shell.style.cssText='max-width:970px;margin:8px auto;color:#41515d;font:16px/1.5 system-ui';
    const disclosure=document.createElement('details');disclosure.innerHTML='<summary style="cursor:pointer;padding:6px 10px">Familienprofil</summary>';
    heading=disclosure.querySelector('summary');heading.style.cssText+=';background:white;color:#263842;border-radius:8px;overflow-wrap:anywhere';
    panel=document.createElement('div');panel.className='family-learning-panel';panel.style.cssText='padding:14px;border:1px solid #d5dce1;border-radius:10px;background:#fff;color:#263842';
    panel.innerHTML='<strong></strong><p data-auto>Automatische Synchronisierung: Ergebnisse werden nach jeder abgeschlossenen Lektion selbstständig gesendet. Offline bleiben sie gespeichert und werden beim nächsten Öffnen mit Internet übertragen. Du musst nichts drücken.</p><p data-status role="status" aria-live="polite"></p><p data-xp></p><p data-apps></p><details><summary>Familienprofil verbinden · für Eltern</summary><p>Verwende den einmaligen Code aus der Elternseite. Ein Familiencode (z. B. ABCD-EFGH) verbindet dieses Gerät mit allen Apps des Kindes; ein App-Code nur mit diesem Fach.</p><form><label>Verbindungscode <input name="code" required autocomplete="off" autocapitalize="off" spellcheck="false"></label> <button>Verbinden</button></form><p data-error role="alert"></p><p>Ergebnisse bleiben auch offline auf diesem Gerät. Vor dem Löschen von Browserdaten bitte die automatische Übertragung abwarten.</p><button type="button" data-sync>Übertragung erneut versuchen · für Eltern</button> <button type="button" data-export>Ergebnisse und Lernstand sichern</button></details>';
    panel.querySelector('strong').textContent='Familienprofil: '+c.child_name+' · '+c.name;
    panel.querySelector('details summary').textContent='Mit dem Familiengerät verbinden · für Eltern';
    panel.querySelector('details p').textContent='Den Geräte-QR für '+c.child_name+' scannen. Einmal pro Browser für alle Fächer. Auf dem iPhone hat jede installierte App einen eigenen Speicher. Dort bitte einen neuen QR direkt in der App scannen.';
    panel.querySelector('form label').firstChild.textContent='Familiencode (nur als Alternative) ';
    scanButton=document.createElement('button');scanButton.type='button';scanButton.textContent='Mit Familien-QR verbinden';scanButton.hidden=true;
    scanButton.onclick=()=>window.FamilyQR.scan(async code=>{await ready;await redeemFamilyCode(code);rememberCode(null);familyCode=null;pairError='';panel.querySelector('[data-error]').textContent='';await flush(true);await status();});
    disclosure.append(panel);shell.append(scanButton,disclosure);shell.dataset.familySdk='fl-3-qrfix';((c.mount_selector&&document.querySelector(c.mount_selector))||document.querySelector('main')||document.body).prepend(shell);notice=panel.querySelector('[data-status]');
    for(const registration of masteryRegistrations)renderMastery(registration);
    panel.querySelector('form').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;
      try{await ready;await redeemFamilyCode(form.elements.code.value);rememberCode(null);familyCode=null;form.reset();panel.querySelector('[data-error]').textContent='Verbunden.';await flush();
      }catch(e){panel.querySelector('[data-error]').textContent=e.status===401?'Code abgelaufen oder bereits verwendet. Bitte neuen Code holen.':e.message;}
      finally{button.disabled=false;await status();}};
    panel.querySelector('[data-sync]').onclick=async()=>{for(const row of await all())if(row.status!=='synced'){row.status='pending';row.next_at=0;await put(row);}await flush();};
    panel.querySelector('[data-export]').onclick=async()=>{
      const progress={};for(const key of c.progress_keys||[])progress[key]=localStorage.getItem(key);
      const snapshot={kind:'family-learning-backup',v:1,app_id:c.app_id,child_id:c.child_id,events:await all(),progress,created_at:new Date().toISOString()};
      const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot)],{type:'application/json'})),a=document.createElement('a');
      a.href=url;a.download=c.app_id+'-sicherung.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    await ready;
    const errorBox=panel.querySelector('[data-error]');panel.insertBefore(errorBox,panel.querySelector('details'));
    errorBox.textContent=pairError;disclosure.open=!!pairError;await status();wake();setInterval(flush,15000);
    async function retryCode(){
      await ready;
      if(familyCode){
        try{await redeemFamilyCode(familyCode);rememberCode(null);familyCode=null;errorBox.textContent='';}
        catch(e){
          errorBox.textContent=e.status===401?'QR-Code abgelaufen oder bereits verwendet. Bitte einen neuen QR-Code anzeigen.':'Verbindung fehlgeschlagen. Bitte erneut versuchen.';
          disclosure.open=true;
          if(e.status&&e.status!==429&&e.status<500){rememberCode(null);familyCode=null;}
        }
      }
      wake();
    }
    addEventListener('online',retryCode);
    addEventListener('hashchange',()=>{
      const f=new URLSearchParams(location.hash.slice(1)),code=f.get('fc_code');if(!code)return;
      f.delete('fc_code');history.replaceState(history.state,'',location.pathname+location.search+(f.size?'#'+f:''));
      familyCode=code;rememberCode(code);retryCode();
    });
    addEventListener('pageshow',wake);addEventListener('focus',wake);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();else flush();});
  }
  window.FamilyLearning={ready,beginUnit,completeUnit,record,proof,flush,requireMastery,addMastery};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
