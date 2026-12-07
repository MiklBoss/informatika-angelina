/* Completion hooks for the existing Informatik trainer. */
(() => {
  const F=window.FamilyLearning;
  let lessonAttempt=null,answered=new Set(),lessonEvidence=[],examAttempt=null;
  const originalOpen=openLesson;
  openLesson=function(id){lessonAttempt=F.beginUnit('info.lesson.'+id);answered=new Set();lessonEvidence=[];return originalOpen(id);};
  const originalRender=renderStep;
  renderStep=function(){originalRender();
    const original=completeBtn.onclick;
    completeBtn.onclick=()=>{
      const needs=activeLesson.steps.map((s,i)=>s.quiz?i:null).filter(i=>i!==null);
      if(activeStep===activeLesson.steps.length-1&&!needs.every(i=>answered.has(i))){toast('Bitte zuerst die Übungsfrage beantworten.');return;}
      if(activeStep===activeLesson.steps.length-1&&lessonAttempt&&needs.length){F.record(lessonAttempt,lessonEvidence);}
      return original();
    };
  };
  const originalAnswer=answer;
  answer=function(btn,correct,why){
    if(btn.closest('#lessonQuiz')&&lessonAttempt&&!answered.has(activeStep)){
      answered.add(activeStep);lessonEvidence.push(F.proof('info.'+activeLesson.id+'.exercise',btn.textContent===correct));
    }
    return originalAnswer(btn,correct,why);
  };
  const originalStart=startInfo;
  startInfo=function(){examAttempt=F.beginUnit('info.exam');return originalStart();};
  const originalNext=nextInfo;
  nextInfo=function(){const finishing=posInfo+1>=roundInfo.length;
    const result=originalNext();
    if(finishing&&modeInfo==='exam'&&marksInfo.length===9){
      F.record(examAttempt,marksInfo.map(({q,ok})=>F.proof('info.q'+allQs.indexOf(q),ok)));
    }
    return result;
  };
  const fresh=[
    ['Du schreibst in ein Formular und möchtest in das nächste Feld. Welche Taste hilft?','Tab','Entf','Feststelltaste'],
    ['Ein Stromausfall unterbricht die Arbeit. Welcher Speicher verliert seinen Inhalt?','RAM','SSD','USB-Stick'],
    ['Ein Kabel soll den PC mit dem Router verbinden. Welcher Anschluss passt?','LAN / Ethernet','HDMI','Kopfhörerbuchse'],
    ['Du suchst ein gespeichertes Referat. Welche Angabe hilft am besten?','Ordner, Dateiname und Endung','Nur die Bildschirmfarbe','Die Mausgeschwindigkeit'],
    ['Die Binärzahl 11 bedeutet 2 + 1. Welcher Dezimalwert ist das?','3','11','2'],
    ['Ein Programm soll zehnmal dieselbe Aktion ausführen. Was passt?','Eine Schleife','Ein Dateiname','Ein Bildschirm'],
    ['Eine KI erfindet eine Quelle. Was solltest du tun?','Die Quelle selbst prüfen','Sie ungeprüft abschreiben','Das Passwort eingeben'],
    ['Du erhältst einen unerwarteten Link zur Passwortabfrage. Was ist sinnvoll?','Nicht eingeben; über die bekannte Adresse prüfen','Passwort sofort senden','Den Code an Freunde schicken'],
    ['Ein Mikrofon nimmt Sprache auf. Welcher Teil von EVA ist das?','Eingabe','Verarbeitung','Ausgabe'],
    ['Eine Datei soll nach dem Ausschalten erhalten bleiben. Wohin speichern?','Auf SSD oder einen anderen dauerhaften Speicher','Nur in den RAM','In die CPU']
  ];
  F.addMastery('info.core','Computer-Grundlagen',()=>fresh.map((q,i)=>({id:'info.fresh.'+i,prompt:q[0],options:q.slice(1)})));
})();
