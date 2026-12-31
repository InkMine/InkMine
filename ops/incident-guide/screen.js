(function(){
  "use strict";
  const {subjects,common}=globalThis.InkMineGuide;
  const el=id=>document.getElementById(id);
  const text=(id,value)=>{el(id).textContent=value;};
  const items=(id,list)=>el(id).replaceChildren(...list.map(value=>{
    const item=document.createElement("li");
    item.textContent=value;
    return item;
  }));
  function controls(id,names,select) {
    const buttons=names.map((label,i)=>{
      const button=document.createElement("button");
      button.type="button";
      button.textContent=label;
      button.onclick=()=>choose(i);
      return button;
    });
    function choose(i) {
      buttons.forEach((button,n)=>button.setAttribute("aria-pressed",String(n===i)));
      select(i);
    }
    el(id).replaceChildren(...buttons);
    choose(0);
  }
  items("common",common);
  controls("menu",subjects.map(s=>s.title),index=>{
    const subject=subjects[index];
    for(const key of ["title","role","label","status","players","finish"])text(key,subject[key]);
    for(const key of ["inspect","action"])items(key,subject[key]);
    controls("variants",subject.variants.map(x=>x[0]),i=>{
      const [,result,explanation]=subject.variants[i];
      text("result",result);
      text("explanation",explanation);
    });
  });
})();
