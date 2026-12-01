(function(){
'use strict';
const {PDFDocument,degrees}=PDFLib;
fetch('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js').then(r=>r.text()).then(t=>{pdfjsLib.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([t],{type:'text/javascript'}))});
const $=(s,r=document)=>r.querySelector(s);
const status=t=>{$('#status').textContent=t||''};
const buf=f=>f.arrayBuffer();
function download(bytes,name,type='application/pdf'){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type}));a.download=name;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
const base=n=>n.replace(/\.[^.]+$/,'');
async function loadPdf(file){
  try{return await PDFDocument.load(await buf(file))}
  catch(e){throw new Error('الملف '+file.name+' مش PDF سليم أو متشفر بباسورد.')}
}
function parseRanges(str,max){
  const out=[];
  for(const part of str.split(/[,،\s]+/).filter(Boolean)){
    const m=part.match(/^(\d+)(?:-(\d+))?$/);
    if(!m)throw new Error('نطاق غلط: '+part);
    let a=+m[1],b=m[2]?+m[2]:a;
    if(a<1||b<a||b>max)throw new Error('النطاق '+part+' برا عدد الصفحات (1-'+max+')');
    out.push([a,b]);
  }
  if(!out.length)throw new Error('اكتب نطاق الصفحات.');
  return out;
}
async function thumbs(file,grid,opts){
  grid.innerHTML='';
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await buf(file))}).promise;
  const pages=[];
  for(let i=1;i<=pdf.numPages;i++){
    const p=await pdf.getPage(i),vp=p.getViewport({scale:.3});
    const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
    await p.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;
    pages.push({idx:i-1,canvas:c,rot:0,sel:false,del:false});
    if(i%5==0)status('بحمّل المعاينة '+i+'/'+pdf.numPages);
  }
  status('');
  return pages;
}
function setupDrop(sec,onFiles){
  const d=$('.drop',sec),inp=$('input',d);
  d.onclick=()=>inp.click();
  inp.onchange=()=>{onFiles([...inp.files]);inp.value=''};
  d.ondragover=e=>{e.preventDefault();d.classList.add('over')};
  d.ondragleave=()=>d.classList.remove('over');
  d.ondrop=e=>{e.preventDefault();d.classList.remove('over');onFiles([...e.dataTransfer.files])};
}
async function guard(btn,fn){
  btn.disabled=true;
  try{await fn()}catch(e){status(e.message||String(e));console.error(e);btn.disabled=false;return}
  btn.disabled=false;
}
function fileList(sec,items,render){
  const ul=$('.files',sec);ul.innerHTML='';
  items.forEach((it,i)=>{
    const li=document.createElement('li');
    li.innerHTML=render(it)+'<button data-a="up">↑</button><button data-a="down">↓</button><button data-a="rm">حذف</button>';
    li.onclick=e=>{const a=e.target.dataset.a;if(!a)return;
      if(a==='rm')items.splice(i,1);
      if(a==='up'&&i>0)[items[i-1],items[i]]=[items[i],items[i-1]];
      if(a==='down'&&i<items.length-1)[items[i+1],items[i]]=[items[i],items[i+1]];
      fileList(sec,items,render)};
    ul.appendChild(li);
  });
}
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// tabs
document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('active',x===b));
  document.querySelectorAll('.tool').forEach(s=>s.hidden=s.id!=='tool-'+b.dataset.tool);
  status('');
});

// MERGE
(function(){
  const sec=$('#tool-merge'),items=[];
  const r=f=>'<span>'+esc(f.name)+'</span>';
  setupDrop(sec,fs=>{items.push(...fs.filter(f=>/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name)));fileList(sec,items,r)});
  $('.go',sec).onclick=e=>guard(e.target,async()=>{
    if(items.length<2)throw new Error('اختار ملفين على الأقل.');
    const out=await PDFDocument.create();
    for(const f of items){status('بدمج '+f.name);const d=await loadPdf(f);
      (await out.copyPages(d,d.getPageIndices())).forEach(p=>out.addPage(p))}
    download(await out.save(),'merged.pdf');status('تم الدمج.');
  });
})();

// SPLIT
(function(){
  const sec=$('#tool-split');let file=null,doc=null;
  setupDrop(sec,async fs=>{file=fs[0];if(!file)return;try{doc=await loadPdf(file);$('.info',sec).textContent=file.name+' - '+doc.getPageCount()+' صفحة';status('')}catch(e){status(e.message);file=null}});
  $('.go',sec).onclick=e=>guard(e.target,async()=>{
    if(!doc)throw new Error('اختار ملف الأول.');
    const n=doc.getPageCount();
    const mode=sec.querySelector('[name=splitmode]:checked').value;
    const ranges=mode==='each'?Array.from({length:n},(_,i)=>[i+1,i+1]):parseRanges($('.ranges',sec).value,n);
    const zip=new JSZip();
    for(const [a,b] of ranges){
      const out=await PDFDocument.create();
      const idx=[];for(let i=a-1;i<b;i++)idx.push(i);
      (await out.copyPages(doc,idx)).forEach(p=>out.addPage(p));
      zip.file(base(file.name)+'_'+(a===b?a:a+'-'+b)+'.pdf',await out.save());
    }
    download(await zip.generateAsync({type:'uint8array'}),base(file.name)+'_split.zip','application/zip');
    status('تم التقسيم: '+ranges.length+' ملف.');
  });
})();

// grid-based tools
function gridTool(id,{cell,onSetup,save,name}){
  const sec=$(id),grid=$('.grid',sec);let file=null,pages=[];
  const draw=()=>{
    grid.innerHTML='';
    pages.forEach((p,i)=>{
      const c=document.createElement('div');c.className='cell'+(p.sel?' sel':'');
      const th=document.createElement('div');th.className='th';th.appendChild(p.canvas);
      p.canvas.style.transform='rotate('+p.rot+'deg)';
      c.appendChild(th);
      const bar=document.createElement('div');bar.className='bar';
      bar.innerHTML='<small>'+(p.idx+1)+'</small>'+cell(p,i,pages.length);
      c.appendChild(bar);
      c.onclick=e=>{const a=e.target.dataset.a;
        if(a==='left'&&i<pages.length-1)[pages[i+1],pages[i]]=[pages[i],pages[i+1]];
        else if(a==='right'&&i>0)[pages[i-1],pages[i]]=[pages[i],pages[i-1]];
        else if(a==='del')pages.splice(i,1);
        else if(a==='rot')p.rot=(p.rot+90)%360;
        else if(a==='rotl')p.rot=(p.rot+270)%360;
        else if(a==='sel'||(!a&&id==='#tool-extract'))p.sel=!p.sel;
        else return;
        draw();if(onSetup&&onSetup.sync)onSetup.sync(pages)};
      grid.appendChild(c);
    });
  };
  setupDrop(sec,async fs=>{
    file=fs[0];if(!file)return;
    try{await loadPdf(file);pages=await thumbs(file,grid);draw();if(onSetup&&onSetup.sync)onSetup.sync(pages)}catch(e){status(e.message);file=null}
  });
  const api={sec,get pages(){return pages},draw};
  if(onSetup&&onSetup.init)onSetup.init(api);
  $('.go',sec).onclick=e=>guard(e.target,async()=>{
    if(!file)throw new Error('اختار ملف الأول.');
    const src=await loadPdf(file);
    const out=await save(src,pages,api);
    download(await out.save(),base(file.name)+name+'.pdf');status('تم.');
  });
}
// REORDER (right/left in RTL: "left" arrow moves later)
gridTool('#tool-reorder',{
  name:'_reordered',
  cell:()=>'<button data-a="right">→</button><button data-a="left">←</button><button data-a="del">حذف</button>',
  async save(src,pages){
    if(!pages.length)throw new Error('مفيش صفحات.');
    const out=await PDFDocument.create();
    (await out.copyPages(src,pages.map(p=>p.idx))).forEach(p=>out.addPage(p));return out;
  }
});
// EXTRACT
gridTool('#tool-extract',{
  name:'_extracted',
  cell:p=>'<button data-a="sel">'+(p.sel?'✓ مختارة':'اختار')+'</button>',
  onSetup:{
    init(api){
      const inp=$('.ranges',api.sec);
      inp.oninput=()=>{
        const pg=api.pages;pg.forEach(p=>p.sel=false);
        try{parseRanges(inp.value,pg.length).forEach(([a,b])=>{for(let i=a;i<=b;i++)pg[i-1].sel=true});status('')}catch(e){status(inp.value?e.message:'')}
        api.draw();
      };
    },
    sync(pages){
      const sel=pages.map((p,i)=>p.sel?i+1:0).filter(Boolean),r=[];
      for(let i=0;i<sel.length;){let j=i;while(sel[j+1]===sel[j]+1)j++;r.push(sel[i]===sel[j]?''+sel[i]:sel[i]+'-'+sel[j]);i=j+1}
      $('#tool-extract .ranges').value=r.join(', ');
    }
  },
  async save(src,pages){
    const idx=pages.filter(p=>p.sel).map(p=>p.idx);
    if(!idx.length)throw new Error('اختار صفحة واحدة على الأقل.');
    const out=await PDFDocument.create();
    (await out.copyPages(src,idx)).forEach(p=>out.addPage(p));return out;
  }
});
// ROTATE
gridTool('#tool-rotate',{
  name:'_rotated',
  cell:()=>'<button data-a="rotl">⟲</button><button data-a="rot">⟳</button>',
  onSetup:{init(api){
    $('.all-left',api.sec).onclick=()=>{api.pages.forEach(p=>p.rot=(p.rot+270)%360);api.draw()};
    $('.all-right',api.sec).onclick=()=>{api.pages.forEach(p=>p.rot=(p.rot+90)%360);api.draw()};
  }},
  async save(src,pages){
    src.getPages().forEach((pg,i)=>{
      const add=pages[i].rot;
      if(add)pg.setRotation(degrees((pg.getRotation().angle+add)%360));
    });
    return src;
  }
});

// IMAGES -> PDF
(function(){
  const sec=$('#tool-img2pdf'),items=[];
  const r=f=>'<img src="'+f.url+'" alt=""><span>'+esc(f.file.name)+'</span>';
  setupDrop(sec,fs=>{
    fs.filter(f=>f.type.startsWith('image/')).forEach(f=>items.push({file:f,url:URL.createObjectURL(f),name:f.name}));
    fileList(sec,items,r);
  });
  async function toPng(file){
    const bmp=await createImageBitmap(file);
    const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
    c.getContext('2d').drawImage(bmp,0,0);
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }
  $('.go',sec).onclick=e=>guard(e.target,async()=>{
    if(!items.length)throw new Error('اختار صورة واحدة على الأقل.');
    const out=await PDFDocument.create(),a4=$('.pagesize',sec).value==='a4';
    for(const it of items){
      status('بحول '+it.file.name);
      let img;const t=it.file.type;
      if(t==='image/jpeg')img=await out.embedJpg(new Uint8Array(await buf(it.file)));
      else if(t==='image/png')img=await out.embedPng(new Uint8Array(await buf(it.file)));
      else img=await out.embedPng(await toPng(it.file));
      let W=img.width,H=img.height,x=0,y=0,w=W,h=H;
      if(a4){W=595.28;H=841.89;const s=Math.min(W/img.width,H/img.height);w=img.width*s;h=img.height*s;x=(W-w)/2;y=(H-h)/2}
      const pg=out.addPage([W,H]);pg.drawImage(img,{x,y,width:w,height:h});
    }
    download(await out.save(),'images.pdf');status('تم التحويل.');
  });
})();
})();
